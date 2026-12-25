-- MySQL 8 port of the SQL Server procedure Proc_mwplban_rpt (MWPL ban report).
--
-- This is a like-for-like translation: same sources, same grouping, same
-- formulas, same output columns in the same order. Nothing was "fixed".
-- Behaviour that looks unintended in the original is marked REVIEW below so
-- it can be decided with the report owner instead of silently changed.
--
-- Syntax translated:
--   ISNULL(a, b)                         -> IFNULL(a, b)
--   dbo.NMAX(a, b) / dbo.NMIN(a, b)      -> GREATEST(a, b) / LEAST(a, b)
--   REPLACE(CONVERT(varchar, d, 106),' ','') -> DATE_FORMAT(d, '%d%b%Y')   e.g. 29Dec2026
--   (BuySell + 4) / BuySell - 4          -> (BuySell + 4) DIV BuySell - 4  (integer division: buy = +1, sell = -1)
--   [type], [Intraday Buy Qty]           -> `Type`, `Intraday Buy Qty`
--   WITH (NOLOCK)                        -> removed (InnoDB reads do not block)
--
-- Assumptions made in translation:
--   * "ExchType = 'D'" is unqualified in the original. ClientPositionDaily,
--     MWPLBASEPOS02 and SpanOptions have no such column, so it is ScripMaster's.
--     That makes the LEFT JOIN to ScripMaster behave as an inner join.
--   * The composed contract name is given an explicit collation
--     (utf8mb4_0900_ai_ci, case-insensitive like SQL Server's default) because
--     MySQL cannot otherwise compare a built-up string with a table column.
--   * CONVERT(varchar, StrikePrice) is rendered without trailing zeros
--     (165, 255.5). The SQL Server result depends on the column's data type.

DELIMITER $$

DROP PROCEDURE IF EXISTS Proc_mwplban_rpt $$

CREATE PROCEDURE Proc_mwplban_rpt(IN p_LoginID VARCHAR(10))
BEGIN
  -- p_LoginID is accepted but unused, as in the original.
  SELECT
    T2.DealerID,
    CASE WHEN T2.TMCode = T2.DealerID THEN 'PRO' ELSE T2.DealerID END AS `Name`,
    CASE WHEN T2.TMCode = T2.DealerID THEN 'PRO' ELSE 'CLIENT' END    AS `Branch`,
    ''                    AS `Zone`,
    T2.SymbolSeries,
    T2.BuyQty             AS `Intraday Buy Qty`,
    T2.SellQty            AS `Intraday Sell Qty`,
    T2.BOD                AS `Base Fut EQ OI`,
    T2.NetPosnQty         AS `Current FUT EQ OI`,
    T2.FutRate            AS `Spot`,
    T2.Delta              AS `Span Delta`,
    T2.FutEqBasePosition,
    T2.FutEqEODPosition,
    T2.VoilationQty,
    CASE WHEN T2.VoilationFlag = 'Y'
         THEN GREATEST(LEAST(T2.VoilationQty * T2.FutRate * 0.01, 100000), 5000)
         ELSE 0
    END                   AS PENALTY,
    ''                    AS `product`,
    T2.LASTRATE
  FROM (
    SELECT
      T1.DealerID, T1.SymbolSeries, T1.Series, T1.StrikePrice, T1.Expiry,
      T1.BOD, T1.NetPosnQty, T1.FutRate, T1.Delta,
      T1.FutEqBasePosition, T1.FutEqEODPosition,
      T1.BuyQty, T1.SellQty, T1.LASTRATE,
      -- Violation flag: same direction (or flat) and larger than base, or direction flipped.
      CASE
        WHEN SIGN(T1.FutEqBasePosition) = SIGN(T1.FutEqEODPosition) OR T1.FutEqEODPosition = 0
          THEN CASE WHEN ABS(T1.FutEqEODPosition) > ABS(T1.FutEqBasePosition) THEN 'Y' ELSE 'N' END
        ELSE 'Y'
      END AS VoilationFlag,
      -- Violation quantity: the increase over base, or the whole position if direction flipped.
      CASE
        WHEN SIGN(T1.FutEqBasePosition) = SIGN(T1.FutEqEODPosition)
          THEN CASE WHEN ABS(T1.FutEqEODPosition) > ABS(T1.FutEqBasePosition)
                    THEN ABS(T1.FutEqEODPosition) - ABS(T1.FutEqBasePosition)
                    ELSE 0 END
        ELSE ABS(T1.FutEqEODPosition)
      END AS VoilationQty,
      T1.TMCode
    FROM (
      SELECT
        T.DealerID, T.SymbolSeries, T.Series, T.StrikePrice, T.Expiry,
        T.BOD, T.NetPosnQty,
        IFNULL(S.LastRate, 0) AS FutRate,
        IFNULL(S.LastRate, 0) AS LASTRATE,
        T.Delta,
        -- REVIEW: SymbolSeries here is already the full contract name
        -- ("SAIL 29Dec2026 FUTURES"), so this partition is per contract, not
        -- per underlying as the original comment ("clientwise scripwise") says.
        SUM(T.BOD * T.Delta)        OVER (PARTITION BY T.DealerID, T.SymbolSeries, T.StrikePrice) AS FutEqBasePosition,
        SUM(T.NetPosnQty * T.Delta) OVER (PARTITION BY T.DealerID, T.SymbolSeries, T.StrikePrice) AS FutEqEODPosition,
        T.TMCode, T.BuyQty, T.SellQty
      FROM (
        SELECT
          A.DealerID,
          CASE WHEN A.AZCat = 'F'
               THEN CONCAT(
                      A.SymbolSeries, ' ', DATE_FORMAT(A.Expiry, '%d%b%Y'),
                      CASE WHEN A.StrikePrice = 0
                           THEN ' FUTURES'
                           ELSE CONCAT(' ', TRIM(TRAILING '.' FROM TRIM(TRAILING '0' FROM CAST(A.StrikePrice AS CHAR))), ' ', A.Series)
                      END)
               ELSE A.SymbolSeries
          END COLLATE utf8mb4_0900_ai_ci AS SymbolSeries,
          A.Series, A.StrikePrice, A.Expiry,
          SUM(A.BOD)        AS BOD,
          SUM(A.NetPosnQty) AS NetPosnQty,
          MAX(A.Delta)      AS Delta,
          A.TMCode,
          SUM(A.BuyQty)     AS BuyQty,
          SUM(A.SellQty)    AS SellQty
        FROM (
          -- Part 1: today's trades and positions.
          -- REVIEW: grouped by the DEALER id, while Part 2 is keyed by CLIENT
          -- code, and BOD is hard-coded to 0 here. A trade row therefore only
          -- merges with its base position when DealerID = client code and
          -- TMCode matches; otherwise it stays a separate row with BOD = 0 and
          -- is removed by "WHERE T1.BOD <> 0" below.
          SELECT
            C.DealerID                                            AS DealerID,
            C.ScripCodeNse                                        AS ScripCodeNse,
            C.SymbolSeries                                        AS SymbolSeries,
            C.xToken                                              AS xToken,
            C.Series                                              AS Series,
            C.StrikePrice                                         AS StrikePrice,
            C.Expiry                                              AS Expiry,
            C.TMCode                                              AS TMCode,
            0                                                     AS BOD,
            C.AZCat                                               AS AZCat,
            SUM(CASE WHEN C.BuySell = 1 THEN C.TradeQty ELSE 0 END) AS BuyQty,
            SUM(CASE WHEN C.BuySell = 2 THEN C.TradeQty ELSE 0 END) AS SellQty,
            SUM(C.BOD + CASE WHEN C.BuySell = 0 THEN 0
                             ELSE ((C.BuySell + 4) DIV C.BuySell - 4) * C.TradeQty END) AS NetPosnQty,
            MAX(IFNULL(SO.Delta, 1))                              AS Delta
          FROM ClientPositionDaily C
          LEFT JOIN ScripMaster S  ON C.xToken = S.ScripCode
          LEFT JOIN SpanOptions SO ON C.xToken = SO.XTOKEN
          WHERE C.`Type` IN ('TD', 'BD', 'DD')
            AND S.ExchType = 'D'
            AND C.ScripCodeNse IN (SELECT B.ScripName FROM BANScrips B WHERE B.`Type` = 'X')
          GROUP BY C.DealerID, C.ScripCodeNse, C.xToken, C.Series, C.StrikePrice,
                   C.Expiry, C.TMCode, C.SymbolSeries, C.AZCat

          UNION ALL

          -- Part 2: base (start of ban) positions.
          -- The original lists the three zero columns as NetPosnQty, buyqty,
          -- sellqty; UNION ALL matches by position and all three are 0, so the
          -- result is the same.
          SELECT
            C.CLIENT_CODE,
            C.SYMBOL,
            C.SYMBOL,
            C.xtoken,
            C.OPTION_TYPE,
            C.STRIKE_PRICE,
            C.EXPIRY_DATE,
            -- REVIEW: proprietary account code 90372 is hard-coded in the original.
            CASE WHEN C.CLIENT_CODE = '90372' THEN '90372' ELSE '' END,
            SUM(C.NET_POSITION),
            'f',
            0,
            0,
            0,
            MAX(IFNULL(SO.Delta, 1))
          FROM MWPLBASEPOS02 C
          LEFT JOIN ScripMaster S  ON C.xtoken = S.ScripCode
          LEFT JOIN SpanOptions SO ON C.xtoken = SO.XTOKEN
          WHERE S.ExchType = 'D'
            AND C.SYMBOL IN (SELECT B.ScripName FROM BANScrips B WHERE B.`Type` = 'X')
          GROUP BY C.CLIENT_CODE, C.SYMBOL, C.xtoken, C.OPTION_TYPE, C.STRIKE_PRICE, C.EXPIRY_DATE
        ) AS A
        GROUP BY A.DealerID, A.ScripCodeNse, A.Series, A.StrikePrice, A.Expiry,
                 A.TMCode, A.AZCat, A.SymbolSeries
      ) AS T
      -- REVIEW: T.SymbolSeries is the contract name by this point, so it never
      -- equals a cash scrip name. Spot / LASTRATE therefore come out as 0, and
      -- any flagged row would get the minimum penalty of 5000.
      LEFT JOIN ScripMaster S
             ON T.SymbolSeries = S.`Name`
            AND S.ExchType = 'C'
            AND S.Exch = 'N'
            AND S.Series IN ('EQ', '')
    ) AS T1
    WHERE T1.BOD <> 0
  ) AS T2;
END $$

DELIMITER ;
