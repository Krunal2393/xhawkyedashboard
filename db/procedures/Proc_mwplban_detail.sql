-- Proc_mwplban_detail — record-level feed for the MWPL ban screen (MySQL 8).
--
-- Proc_mwplban_rpt (the like-for-like port) returns one finished line per
-- contract. The screen needs three levels built from ONE response, so this
-- procedure returns the records underneath that report, un-aggregated:
--
--   result set 1  base positions   one row per MWPLBASEPOS02 row
--   result set 2  trades/positions one row per ClientPositionDaily row
--
-- Both use the same sources, the same filters and the same per-row arithmetic
-- as Proc_mwplban_rpt. The browser then groups them (client + scrip, then
-- dealer + contract) and applies the violation and penalty formulas.
--
-- Deliberate differences from Proc_mwplban_rpt, each fixing a REVIEW item:
--   1. Rows are keyed by CLIENT code on both sides. The original keys trades
--      by dealer id and base positions by client code, so they never combine.
--      The dealer is still returned (DEALERID) for the second level.
--   2. SPOT is looked up by the underlying scrip name. The original joins the
--      cash price on the full contract name, which never matches.
--   3. Every lookup is a scalar sub-query, so a duplicate in ScripMaster or
--      SpanOptions can never multiply a quantity.
--   4. The proprietary account is recognised as client code = trading member
--      code instead of the hard-coded '90372'.
--
--   5. Carried-forward client positions (Type 'F') are read as well as the
--      day's rows (Type 'TD','BD','DD'). The original skips them, which leaves
--      the current position at 0 for a client who simply still holds the base
--      position. In the n.Prime "Ban Violations" screenshots the current
--      position of such a client equals its carried-forward quantity
--      (M001: AMBUJACEM 120000, SAIL 1391200 — the BOD of its Type 'F' rows).
--
-- Unchanged on purpose: derivative scrips only, scrips in BANScrips with
-- Type 'X', the buy/sell sign, and the default delta of 1 when SpanOptions
-- has no row.

DELIMITER $$

DROP PROCEDURE IF EXISTS Proc_mwplban_detail $$

CREATE PROCEDURE Proc_mwplban_detail(IN p_LoginID VARCHAR(10))
BEGIN
  -- p_LoginID is accepted for parity with Proc_mwplban_rpt, which does not use it either.

  -- Result set 1: base positions (position when the scrip entered the ban).
  SELECT
    CONCAT('B', C.Id)                                   AS RecordId,
    'BASE'                                              AS RecordSource,
    C.CLIENT_CODE                                       AS ClientID,
    C.SYMBOL                                            AS Symbol,
    CASE WHEN C.CLIENT_CODE = C.TRADING_MBR_CODE THEN 'PRO' ELSE C.CLIENT_CODE END AS NAME,
    NULL                                                AS DEALERID,
    CONCAT(C.SYMBOL, ' ', DATE_FORMAT(C.EXPIRY_DATE, '%d%b%Y'),
           CASE WHEN C.STRIKE_PRICE = 0 THEN ' FUTURES'
                ELSE CONCAT(' ', TRIM(TRAILING '.' FROM TRIM(TRAILING '0' FROM CAST(C.STRIKE_PRICE AS CHAR))), ' ', IFNULL(C.OPTION_TYPE, ''))
           END)                                         AS SCRIPT,
    ''                                                  AS Zone,
    CASE WHEN C.CLIENT_CODE = C.TRADING_MBR_CODE THEN 'PRO' ELSE 'CLIENT' END AS BranchId,
    ''                                                  AS Product,
    C.NET_POSITION                                      AS BaseQty,
    0                                                   AS IntradayBuyQty,
    0                                                   AS IntradaySellQty,
    0                                                   AS PositionQty,
    (SELECT MAX(S.LastRate) FROM ScripMaster S
      WHERE S.ScripCode = C.xtoken AND S.ExchType = 'D') AS LTP,
    (SELECT MAX(S.LastRate) FROM ScripMaster S
      WHERE S.`Name` = C.SYMBOL AND S.ExchType = 'C' AND S.Exch = 'N' AND S.Series IN ('EQ', '')) AS SPOT,
    IFNULL((SELECT MAX(SO.Delta) FROM SpanOptions SO WHERE SO.XTOKEN = C.xtoken), 1) AS SPAN_DELTA,
    C.TRADING_MBR_CODE                                  AS TMCode,
    C.INSTRUMENT_TYPE                                   AS InstrumentType,
    C.EXPIRY_DATE                                       AS Expiry,
    C.STRIKE_PRICE                                      AS StrikePrice,
    C.OPTION_TYPE                                       AS OptionType,
    C.xtoken                                            AS xToken,
    C.`Date`                                            AS BaseDate,
    C.CLEARING_MBR_CODE                                 AS ClearingMemberCode
  FROM MWPLBASEPOS02 C
  WHERE EXISTS (SELECT 1 FROM ScripMaster S WHERE S.ScripCode = C.xtoken AND S.ExchType = 'D')
    AND C.SYMBOL IN (SELECT B.ScripName FROM BANScrips B WHERE B.`Type` = 'X')
    AND C.NET_POSITION <> 0   -- a zero base position carries no information
  ORDER BY C.CLIENT_CODE, C.SYMBOL, C.EXPIRY_DATE, C.STRIKE_PRICE, C.Id;

  -- Result set 2: today's trades and position rows.
  SELECT
    CONCAT('T', C.Id)                                   AS RecordId,
    'TRADE'                                             AS RecordSource,
    C.ClientCode                                        AS ClientID,
    C.ScripCodeNse                                      AS Symbol,
    CASE WHEN C.ClientCode = C.TMCode THEN 'PRO' ELSE IFNULL(C.ClientName, C.ClientCode) END AS NAME,
    C.DealerID                                          AS DEALERID,
    CASE WHEN C.AZCat = 'F'
         THEN CONCAT(C.SymbolSeries, ' ', DATE_FORMAT(C.Expiry, '%d%b%Y'),
                CASE WHEN C.StrikePrice = 0 THEN ' FUTURES'
                     ELSE CONCAT(' ', TRIM(TRAILING '.' FROM TRIM(TRAILING '0' FROM CAST(C.StrikePrice AS CHAR))), ' ', IFNULL(C.Series, ''))
                END)
         ELSE C.SymbolSeries
    END                                                 AS SCRIPT,
    ''                                                  AS Zone,
    CASE WHEN C.ClientCode = C.TMCode THEN 'PRO' ELSE 'CLIENT' END AS BranchId,
    ''                                                  AS Product,
    0                                                   AS BaseQty,
    CASE WHEN C.BuySell = 1 THEN C.TradeQty ELSE 0 END  AS IntradayBuyQty,
    CASE WHEN C.BuySell = 2 THEN C.TradeQty ELSE 0 END  AS IntradaySellQty,
    -- Same expression as Proc_mwplban_rpt: opening quantity plus signed trade quantity.
    IFNULL(C.BOD, 0) + CASE WHEN C.BuySell = 0 THEN 0
                            ELSE ((C.BuySell + 4) DIV C.BuySell - 4) * C.TradeQty END AS PositionQty,
    (SELECT MAX(S.LastRate) FROM ScripMaster S
      WHERE S.ScripCode = C.xToken AND S.ExchType = 'D') AS LTP,
    (SELECT MAX(S.LastRate) FROM ScripMaster S
      WHERE S.`Name` = C.ScripCodeNse AND S.ExchType = 'C' AND S.Exch = 'N' AND S.Series IN ('EQ', '')) AS SPOT,
    IFNULL((SELECT MAX(SO.Delta) FROM SpanOptions SO WHERE SO.XTOKEN = C.xToken), 1) AS SPAN_DELTA,
    C.TMCode                                            AS TMCode,
    C.InstrumentType                                    AS InstrumentType,
    C.Expiry                                            AS Expiry,
    C.StrikePrice                                       AS StrikePrice,
    C.Series                                            AS OptionType,
    C.xToken                                            AS xToken,
    C.`Type`                                            AS PositionType,
    C.BranchId                                          AS DealerBranchId,
    C.BuySell                                           AS BuySell,
    C.TradeQty                                          AS TradeQty,
    C.TrdPrice                                          AS TrdPrice,
    C.BOD                                               AS BOD,
    C.Rate                                              AS Rate,
    C.Amount                                            AS Amount,
    C.OrderNo                                           AS OrderNo,
    C.TradeNo                                           AS TradeNo,
    C.OrderTime                                         AS OrderTime,
    C.TrdTime                                           AS TrdTime,
    C.TerminalID                                        AS TerminalID,
    C.NNFCode                                           AS NNFCode,
    C.DataDt                                            AS DataDt
  FROM ClientPositionDaily C
  WHERE C.`Type` IN ('TD', 'BD', 'DD', 'F')   -- 'F' = carried forward, see difference 5
    AND EXISTS (SELECT 1 FROM ScripMaster S WHERE S.ScripCode = C.xToken AND S.ExchType = 'D')
    AND C.ScripCodeNse IN (SELECT B.ScripName FROM BANScrips B WHERE B.`Type` = 'X')
  ORDER BY C.ClientCode, C.ScripCodeNse, C.Expiry, C.StrikePrice, C.TrdTime, C.Id;
END $$

DELIMITER ;
