-- PROC_scenarioreport — MySQL 8 port of the SQL Server procedure of the same
-- name. Feeds the SCENARIO screen: one line per dealer/client with the MTM
-- re-priced at fixed moves of the last rate (+/-3, 5, 8, 10, 15 %).
--
-- The supplied text does not compile in SQL Server: the margin join compares
-- s.scripcodense with t2.scripcodense, and neither side has that column.
-- CHANGED (1): the margin is joined by client code only, summed over all
-- scrips, so each dealer keeps exactly one line.
-- ADDED (2): FutMTM is returned as well (the original computes it and the
-- screen has a Futures MTM column, but the final SELECT left it out).
-- OPTMTM was listed twice in the original and is returned once.
-- CHANGED (3): FAMILY, ZONE and DEPOSIT were hard-coded '' in the original.
-- They now come from DemoClientInfo, which only "npm run db:demo" fills; with
-- that table empty they are blank / 0, as before.
-- Everything else is unchanged; only the dialect differs.
--
-- REVIEW items found in the original and kept as they are:
--   1. Only futures are read (Series = ''), so OPTMTM and INTRAOptMTM are
--      always 0 and options are not part of any scenario.
--   2. [S-15MTM] multiplies by 0.15, not 0.85.
--   3. MAXLOSS compares [S-5MTM] with itself and [S-10MTM] with itself, so
--      [S+5MTM] and [S+10MTM] never take part.
--   4. The scenarios are fixed. The screen's own scenario list (Stock Jump %,
--      IV Jump %) is not part of this procedure.
--   5. @LoginId is not used.

DELIMITER $$

DROP PROCEDURE IF EXISTS PROC_scenarioreport $$

CREATE PROCEDURE PROC_scenarioreport(IN p_LoginId VARCHAR(10))
BEGIN
  SELECT T2.DealerId AS Dealerid, T2.DealerName, T2.Branch, T2.M2M,
         (S.SPANMGN + S.EXPOSUREMGN + S.ADDEXPMGN) AS MarginUtil,
         (S.SPANMGN + S.EXPOSUREMGN + S.ADDEXPMGN) AS T1MarginUtil,
         T2.FutMTM, T2.OPTMTM, T2.MONTHLYMTM, IFNULL(D.Family, '') AS FAMILY, IFNULL(D.Zone, '') AS ZONE, IFNULL(D.Deposit, 0) AS DEPOSIT,   -- CHANGED (3)
         T2.INTRAFutMTM, T2.INTRAOptMTM,
         LEAST(
           LEAST(
             LEAST( LEAST(T2.`S+3MTM`, T2.`S-3MTM`), LEAST(T2.`S-5MTM`, T2.`S-5MTM`) ),
             LEAST( LEAST(T2.`S+8MTM`, T2.`S-8MTM`), LEAST(T2.`S-10MTM`, T2.`S-10MTM`) )
           ),
           LEAST(T2.`S+15MTM`, T2.`S-15MTM`)
         ) - T2.Booked AS MAXLOSS,
         T2.`S+5MTM` - T2.Booked AS `S+5MTM`, T2.`S-5MTM` - T2.Booked AS `S-5MTM`,
         T2.`S+10MTM` - T2.Booked AS `S+10MTM`, T2.`S-10MTM` - T2.Booked AS `S-10MTM`
  FROM (
    SELECT T1.DealerId DealerId, T1.clientname DealerName, T1.BranchId Branch
         , SUM(BkdFnoPL) Booked
         , SUM(FNOMTM) - SUM(BkdFnoPL) M2M, SUM(FutMTM) FutMTM, SUM(OptMTM) OPTMTM, SUM(MONTHLYMTM) MONTHLYMTM
         , SUM(INTRAOptMTM) INTRAOptMTM, SUM(INTRAFutMTM) INTRAFutMTM
         , SUM(`S+3MTM`) `S+3MTM`, SUM(`S-3MTM`) `S-3MTM`, SUM(`S+5MTM`) `S+5MTM`, SUM(`S-5MTM`) `S-5MTM`
         , SUM(`S+8MTM`) `S+8MTM`, SUM(`S-8MTM`) `S-8MTM`, SUM(`S+10MTM`) `S+10MTM`, SUM(`S-10MTM`) `S-10MTM`
         , SUM(`S+15MTM`) `S+15MTM`, SUM(`S-15MTM`) `S-15MTM`
    FROM
      ( SELECT T.DealerID DealerId, T.DealerID ClientCode, T.clientname, T.BranchId, T.ScripCodeNse, T.BOD, T.Rate
             , T.BuyValue, T.BuyQty, T.SellValue, T.SellQty, (T.BOD + T.BuyQty - T.SellQty) NetPosn
             , CASE WHEN `Type` IN ('F', 'TD') THEN NetPosnQty * IFNULL(LastRate,0) + SellValue - BuyValue - (BOD * Rate) ELSE 0 END FNOMTM
             , CASE WHEN `Type` IN ('FO') THEN NetPosnQty * IFNULL(LastRate,0) + SellValue - BuyValue - (BOD * Rate) ELSE 0 END MONTHLYMTM
             , CASE WHEN `Type` IN ('F') AND Series = '' THEN NetPosnQty * IFNULL(LastRate,0) + SellValue - BuyValue - (BOD * Rate) ELSE 0 END FutMTM
             , CASE WHEN `Type` IN ('F','TD') AND Series = '' THEN NetPosnQty * IFNULL(LastRate,0) + SellValue - BuyValue - (BOD * Rate) ELSE 0 END INTRAFutMTM
             , CASE WHEN `Type` IN ('F') AND Series <> '' THEN NetPosnQty * IFNULL(LastRate,0) + SellValue - BuyValue - (BOD * Rate) ELSE 0 END OptMTM
             , CASE WHEN `Type` IN ('F','TD') AND Series <> '' THEN NetPosnQty * IFNULL(LastRate,0) + SellValue - BuyValue - (BOD * Rate) ELSE 0 END INTRAOptMTM
             , CASE WHEN `Type` IN ('F', 'TD') THEN NetPosnQty * (IFNULL(LastRate,0) * 1.03) + SellValue - BuyValue - (BOD * Rate) ELSE 0 END `S+3MTM`
             , CASE WHEN `Type` IN ('F', 'TD') THEN NetPosnQty * (IFNULL(LastRate,0) * 0.97) + SellValue - BuyValue - (BOD * Rate) ELSE 0 END `S-3MTM`
             , CASE WHEN `Type` IN ('F', 'TD') THEN NetPosnQty * (IFNULL(LastRate,0) * 1.05) + SellValue - BuyValue - (BOD * Rate) ELSE 0 END `S+5MTM`
             , CASE WHEN `Type` IN ('F', 'TD') THEN NetPosnQty * (IFNULL(LastRate,0) * 0.95) + SellValue - BuyValue - (BOD * Rate) ELSE 0 END `S-5MTM`
             , CASE WHEN `Type` IN ('F', 'TD') THEN NetPosnQty * (IFNULL(LastRate,0) * 1.08) + SellValue - BuyValue - (BOD * Rate) ELSE 0 END `S+8MTM`
             , CASE WHEN `Type` IN ('F', 'TD') THEN NetPosnQty * (IFNULL(LastRate,0) * 0.92) + SellValue - BuyValue - (BOD * Rate) ELSE 0 END `S-8MTM`
             , CASE WHEN `Type` IN ('F', 'TD') THEN NetPosnQty * (IFNULL(LastRate,0) * 1.10) + SellValue - BuyValue - (BOD * Rate) ELSE 0 END `S+10MTM`
             , CASE WHEN `Type` IN ('F', 'TD') THEN NetPosnQty * (IFNULL(LastRate,0) * 0.90) + SellValue - BuyValue - (BOD * Rate) ELSE 0 END `S-10MTM`
             , CASE WHEN `Type` IN ('F', 'TD') THEN NetPosnQty * (IFNULL(LastRate,0) * 1.15) + SellValue - BuyValue - (BOD * Rate) ELSE 0 END `S+15MTM`
             , CASE WHEN `Type` IN ('F', 'TD') THEN NetPosnQty * (IFNULL(LastRate,0) * 0.15) + SellValue - BuyValue - (BOD * Rate) ELSE 0 END `S-15MTM`
             , CASE WHEN `Type` IN ('F', 'TD') THEN LEAST(CASE WHEN BOD > 0 THEN BOD ELSE 0 END + BuyQty, CASE WHEN BOD < 0 THEN -1 * BOD ELSE 0 END + SellQty)
                 * ((CASE WHEN (CASE WHEN BOD < 0 THEN -1 * BOD ELSE 0 END + SellQty) IS NULL OR (CASE WHEN BOD < 0 THEN -1 * BOD ELSE 0 END + SellQty) = 0 THEN 0 ELSE (CASE WHEN BOD < 0 THEN -1 * BODValue ELSE 0 END + SellValue) / (CASE WHEN BOD < 0 THEN -1 * BOD ELSE 0 END + SellQty) END)
                  - (CASE WHEN (CASE WHEN BOD > 0 THEN BOD ELSE 0 END + BuyQty) IS NULL OR (CASE WHEN BOD > 0 THEN BOD ELSE 0 END + BuyQty) = 0 THEN 0 ELSE (CASE WHEN BOD > 0 THEN BODValue ELSE 0 END + BuyValue) / (CASE WHEN BOD > 0 THEN BOD ELSE 0 END + BuyQty) END)) ELSE 0 END BkdFnoPL
        FROM
          (
            SELECT C.DealerID, C.ClientCode, C.ClientName clientname, C.BranchId, C.ScripCode, CASE WHEN C.ScripCodeNse = 'MINIFTY' THEN 'NIFTY' ELSE C.ScripCodeNse END ScripCodeNse
                 , C.SymbolSeries SymbolSeries, IFNULL(C.Series, '') Series, 'F' Exch, S.ExchType ExchType, 'F' `Type`, C.Expiry, C.StrikePrice
                 , SUM(C.BOD) BOD, MAX(C.Rate) Rate
               , SUM(C.BOD) * MAX(C.Rate) BODValue
               , SUM(CASE WHEN C.BuySell = 1 THEN C.TradeQty ELSE 0 END) BuyQty
               , SUM(CASE WHEN C.BuySell = 1 THEN (IFNULL(C.TradeQty,0) * IFNULL(C.TrdPrice,0)) ELSE 0 END) BuyValue
               , SUM(CASE WHEN C.BuySell = 2 THEN C.TradeQty ELSE 0 END) SellQty
               , SUM(CASE WHEN C.BuySell = 2 THEN (IFNULL(C.TradeQty,0) * IFNULL(C.TrdPrice,0)) ELSE 0 END) SellValue
                 , IFNULL(S.LastRate,0) LastRate, C.AZCat, IFNULL(S.FutRate,0) FutRate
                 , SUM(C.BOD + CASE WHEN C.BuySell = 0 THEN 0 ELSE ((C.BuySell + 4) DIV C.BuySell - 4) * C.TradeQty END) NetPosnQty
            FROM ClientPositionDaily C
                 INNER JOIN ScripMaster S ON (C.xToken = S.ScripCode)
            WHERE C.`Type` IN ('F','TD','DD') AND C.DealerID <> '' AND S.Exch = 'N' AND S.ExchType = 'D' AND IFNULL(C.Series, '') = ''
            GROUP BY C.DealerID, C.ClientCode, C.ScripCode, C.ClientName, C.BranchId, C.ScripCodeNse, C.SymbolSeries, C.Series
                   , S.Exch, S.ExchType, C.Expiry, C.StrikePrice, S.LastRate, S.FutRate, C.AZCat

            UNION ALL

            SELECT C.DealerID, C.ClientCode, C.ClientName clientname, C.BranchId, C.ScripCode, CASE WHEN C.ScripCodeNse = 'MINIFTY' THEN 'NIFTY' ELSE C.ScripCodeNse END ScripCodeNse
                 , C.SymbolSeries SymbolSeries, IFNULL(C.Series, '') Series, 'F' Exch, S.ExchType ExchType, 'FO' `Type`, C.Expiry, C.StrikePrice
                 , SUM(C.BOD) BOD, MAX(C.Rate) Rate
               , SUM(C.BOD) * MAX(C.Rate) BODValue
               , SUM(CASE WHEN C.BuySell = 1 THEN C.TradeQty ELSE 0 END) BuyQty
               , SUM(CASE WHEN C.BuySell = 1 THEN (IFNULL(C.TradeQty,0) * IFNULL(C.TrdPrice,0)) ELSE 0 END) BuyValue
               , SUM(CASE WHEN C.BuySell = 2 THEN C.TradeQty ELSE 0 END) SellQty
               , SUM(CASE WHEN C.BuySell = 2 THEN (IFNULL(C.TradeQty,0) * IFNULL(C.TrdPrice,0)) ELSE 0 END) SellValue
                 , IFNULL(S.LastRate,0) LastRate, C.AZCat, IFNULL(S.FutRate,0) FutRate
                 , SUM(C.BOD + CASE WHEN C.BuySell = 0 THEN 0 ELSE ((C.BuySell + 4) DIV C.BuySell - 4) * C.TradeQty END) NetPosnQty
            FROM clientpositiondaily_pledge C
                 INNER JOIN ScripMaster S ON (C.xToken = S.ScripCode)
            WHERE C.`Type` IN ('DD') AND C.DealerID <> '' AND S.Exch = 'N' AND S.ExchType = 'D' AND IFNULL(C.Series, '') = ''
            GROUP BY C.DealerID, C.ClientCode, C.ScripCode, C.ClientName, C.BranchId, C.ScripCodeNse, C.SymbolSeries, C.Series
                   , S.Exch, S.ExchType, C.Expiry, C.StrikePrice, S.LastRate, S.FutRate, C.AZCat
          ) AS T
      ) AS T1
    WHERE T1.BOD IS NOT NULL
    GROUP BY T1.DealerId, T1.ClientCode, T1.clientname, T1.BranchId
  ) AS T2
  LEFT JOIN ( SELECT ClientCode, SUM(SpanMgn) SPANMGN, SUM(ExposureMgn) EXPOSUREMGN, SUM(AddExpMgn) ADDEXPMGN
              FROM SpanExposureMgnDW GROUP BY ClientCode ) AS S ON (S.ClientCode = T2.DealerId)   -- CHANGED (1)
  LEFT JOIN DemoClientInfo AS D ON (D.ClientCode = T2.DealerId)                          -- CHANGED (3)
  ORDER BY T2.DealerId;
END $$

DELIMITER ;
