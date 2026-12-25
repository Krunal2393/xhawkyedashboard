-- Proc_MainReport — MySQL 8 port of the SQL Server procedure of the same name.
-- Feeds the MAIN REPORT screen: one line per dealer/client + contract. The
-- browser rolls the lines up to one row per client.
--
-- The logic is unchanged. Only the dialect differs (ISNULL -> IFNULL,
-- dbo.nmin -> LEAST, dbo.divide -> a guarded division that gives 0 for a zero divisor, [type] -> `Type`, integer "/" -> DIV,
-- a blank Series is matched as NULL or '').
--
-- REVIEW items found in the original and kept as they are:
--   1. The pledge block is labelled Exch 'FO' / Type 'F'. The monthly figures
--      test Type = 'FO', which therefore never matches: MONTHLYMTM is always 0
--      and the pledge rows are counted in the daily MTM instead. The other
--      procedures label the same block Type 'FO'; the two labels look swapped.
-- CHANGED: the original returns '' as the client name in all three blocks.
--   Here it returns ClientPositionDaily.ClientName (blank when that is empty),
--   so the Name column fills as soon as the position data carries names.
--   2. The pledge block hard-codes Branch 'JVGC' for every dealer.
--   3. NSEFONetPremium and BSEFONetPremium use the same expression.
--   4. MarginAvailable and T1_MarginUtil repeat the FOMarginUtil expression;
--      the SpanExposureMgnRestDW join (SC) is not used by any column.
--   5. The original returns MONTHLYMTM_NEW twice; it is returned once here
--      (a JSON row cannot hold two columns with one name).
--   6. @LoginID is not used.

DELIMITER $$

DROP PROCEDURE IF EXISTS Proc_MainReport $$

CREATE PROCEDURE Proc_MainReport(IN p_LoginID VARCHAR(10))
BEGIN
  SELECT T1.DealerId AS CLIENTID, T1.Branch AS Branch, T1.ScripCodeNse AS scripcodense, T1.Series AS SERIES,
         T1.Expiry AS EXPIRY, T1.StrikePrice AS StrikePrice, T1.clientname AS `Name`,
         SUM(T1.OptionPremium) AS FOPayInPayOut,
         SUM(T1.ProfitLoss) AS TOTALPNL,
         SUM(T1.MONTHLYProfitLoss) + SUM(T1.MONTHLYFNOMTM) - SUM(T1.MONTHLYBkdFnoPL) AS MONTHLYMTM,
         SUM(T1.ProfitLoss) + SUM(T1.FNOMTM) - SUM(T1.BkdFnoPL) AS MTM,
         SUM(T1.MONTHLYProfitLoss) + SUM(T1.MONTHLYFNOMTM) - SUM(T1.MONTHLYBkdFnoPL) AS MONTHLYMTM_NEW,
         SUM(T1.EQOptionPremium) AS EQPayInPayOut,
         IFNULL(MAX(S.SpanMgn), 0) + IFNULL(MAX(S.ExposureMgn), 0) + IFNULL(MAX(S.Addmgn), 0) AS FOMarginUtil,
         IFNULL(MAX(PK.PeakMarginTotal), 0) AS Test_TotalPeakMargin,
         IFNULL(MAX(PK.PeakMarginTotal), 0) AS PeakMargin,
         IFNULL(MAX(LB.LedBal), 0) AS Ledger,
         IFNULL(MAX(S.SpanMgn), 0) + IFNULL(MAX(S.ExposureMgn), 0) + IFNULL(MAX(S.Addmgn), 0) AS MarginAvailable,
         IFNULL(MAX(S.SpanMgn), 0) + IFNULL(MAX(S.ExposureMgn), 0) + IFNULL(MAX(S.Addmgn), 0) AS T1_MarginUtil,
         SUM(T1.NSEFONetPremium) AS NSEFONetPremium,
         SUM(T1.BSEFONetPremium) AS BSEFONetPremium,
         SUM(T1.NetPremium) AS DayPremium
  FROM
    ( SELECT T.DealerID DealerId, T.Branch Branch, T.clientname, T.ScripCodeNse, T.Series, T.Expiry, T.StrikePrice, T.BOD, T.Rate
           , T.BuyValue, T.BuyQty, T.SellValue, T.SellQty, (T.BOD + T.BuyQty - T.SellQty) NetPosn
           , CASE WHEN `Type` IN ('F') THEN NetPosnQty * IFNULL(LastRate,0) + SellValue - BuyValue - (BOD * Rate) ELSE 0 END FNOMTM
           , CASE WHEN `Type` IN ('FO') THEN NetPosnQty * IFNULL(LastRate,0) + SellValue - BuyValue - (BOD * Rate) ELSE 0 END MONTHLYFNOMTM
           , CASE WHEN Series IN ('CE','PE') THEN SellValue - BuyValue ELSE 0 END OptionPremium
           , CASE WHEN `Type` = 'E' THEN SellValue - BuyValue ELSE 0 END EQOptionPremium
           , CASE WHEN Series IN ('CE','PE') THEN BuyValue - SellValue ELSE 0 END NetPremium
           , CASE WHEN Series IN ('CE','PE') AND `Type` IN ('F') THEN BuyValue - SellValue ELSE 0 END NSEFONetPremium
           , CASE WHEN Series IN ('CE','PE') AND `Type` IN ('F') THEN BuyValue - SellValue ELSE 0 END BSEFONetPremium
           , CASE WHEN `Type` IN ('F', 'TD') THEN LEAST(CASE WHEN BOD > 0 THEN BOD ELSE 0 END + BuyQty, CASE WHEN BOD < 0 THEN -1 * BOD ELSE 0 END + SellQty)
                 * ((CASE WHEN (CASE WHEN BOD < 0 THEN -1 * BOD ELSE 0 END + SellQty) IS NULL OR (CASE WHEN BOD < 0 THEN -1 * BOD ELSE 0 END + SellQty) = 0 THEN 0 ELSE (CASE WHEN BOD < 0 THEN -1 * BODValue ELSE 0 END + SellValue) / (CASE WHEN BOD < 0 THEN -1 * BOD ELSE 0 END + SellQty) END)
                  - (CASE WHEN (CASE WHEN BOD > 0 THEN BOD ELSE 0 END + BuyQty) IS NULL OR (CASE WHEN BOD > 0 THEN BOD ELSE 0 END + BuyQty) = 0 THEN 0 ELSE (CASE WHEN BOD > 0 THEN BODValue ELSE 0 END + BuyValue) / (CASE WHEN BOD > 0 THEN BOD ELSE 0 END + BuyQty) END)) ELSE 0 END BkdFnoPL
           , CASE WHEN `Type` IN ('FO') THEN LEAST(CASE WHEN BOD > 0 THEN BOD ELSE 0 END + BuyQty, CASE WHEN BOD < 0 THEN -1 * BOD ELSE 0 END + SellQty)
                 * ((CASE WHEN (CASE WHEN BOD < 0 THEN -1 * BOD ELSE 0 END + SellQty) IS NULL OR (CASE WHEN BOD < 0 THEN -1 * BOD ELSE 0 END + SellQty) = 0 THEN 0 ELSE (CASE WHEN BOD < 0 THEN -1 * BODValue ELSE 0 END + SellValue) / (CASE WHEN BOD < 0 THEN -1 * BOD ELSE 0 END + SellQty) END)
                  - (CASE WHEN (CASE WHEN BOD > 0 THEN BOD ELSE 0 END + BuyQty) IS NULL OR (CASE WHEN BOD > 0 THEN BOD ELSE 0 END + BuyQty) = 0 THEN 0 ELSE (CASE WHEN BOD > 0 THEN BODValue ELSE 0 END + BuyValue) / (CASE WHEN BOD > 0 THEN BOD ELSE 0 END + BuyQty) END)) ELSE 0 END MONTHLYBkdFnoPL
           , CASE WHEN `Type` = 'E' AND NetPosnQty <> 0 THEN
                CASE WHEN NetPosnQty > 0 THEN (LastRate - (CASE WHEN (BOD + BuyQty) IS NULL OR (BOD + BuyQty) = 0 THEN 0 ELSE (BuyValue + BODValue) / (BOD + BuyQty) END)) * NetPosnQty
                     ELSE (LastRate - (CASE WHEN (SellQty + BOD) IS NULL OR (SellQty + BOD) = 0 THEN 0 ELSE (SellValue + BODValue) / (SellQty + BOD) END)) * NetPosnQty END ELSE 0 END ProfitLoss
           , CASE WHEN `Type` = 'FO' AND NetPosnQty <> 0 THEN
                CASE WHEN NetPosnQty > 0 THEN (LastRate - (CASE WHEN (BOD + BuyQty) IS NULL OR (BOD + BuyQty) = 0 THEN 0 ELSE (BuyValue + BODValue) / (BOD + BuyQty) END)) * NetPosnQty
                     ELSE (LastRate - (CASE WHEN (SellQty + BOD) IS NULL OR (SellQty + BOD) = 0 THEN 0 ELSE (SellValue + BODValue) / (SellQty + BOD) END)) * NetPosnQty END ELSE 0 END MONTHLYProfitLoss
      FROM
        (
          -- Cash segment (equity) trades
          SELECT C.DealerID, C.BranchId Branch, IFNULL(C.ClientName, '') clientname, C.ScripCode, C.ScripCodeNse
               , C.SymbolSeries SymbolSeries, IFNULL(C.Series, '') Series, 'C' Exch, S.ExchType ExchType, 'E' `Type`
               , C.Expiry, 0 StrikePrice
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
          WHERE C.`Type` IN ('TN','TB','DC') AND S.ExchType = 'C' AND C.DealerID <> ''
            AND C.WareHouseCode = '2'
          GROUP BY C.DealerID, C.BranchId, C.ClientCode, C.ClientName, C.ScripCode, C.ScripCodeNse, C.SymbolSeries, C.Series
                 , S.Exch, S.ExchType, C.Expiry, S.LastRate, S.FutRate, C.AZCat

          UNION ALL

          -- Derivative trades of the day
          SELECT C.DealerID, C.BranchId Branch, IFNULL(C.ClientName, '') clientname, C.ScripCode, CASE WHEN C.ScripCodeNse = 'MINIFTY' THEN 'NIFTY' ELSE C.ScripCodeNse END ScripCodeNse
               , C.SymbolSeries SymbolSeries, IFNULL(C.Series, '') Series, 'F' Exch, S.ExchType ExchType, 'F' `Type`
               , C.Expiry, C.StrikePrice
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
          WHERE C.`Type` IN ('TD','DD','BD') AND C.DealerID <> '' AND S.ExchType = 'D'
            AND C.WareHouseCode = '2'
          GROUP BY C.DealerID, C.ClientCode, C.BranchId, C.ScripCode, C.ClientName, C.ScripCodeNse, C.SymbolSeries, C.Series
                 , S.Exch, S.ExchType, C.Expiry, C.StrikePrice, S.LastRate, S.FutRate, C.AZCat

          UNION ALL

          -- Month-to-date derivative positions (pledge table). REVIEW 1 and 2.
          SELECT C.DealerID, 'JVGC' Branch, IFNULL(C.ClientName, '') clientname, C.ScripCode, CASE WHEN C.ScripCodeNse = 'MINIFTY' THEN 'NIFTY' ELSE C.ScripCodeNse END ScripCodeNse
               , C.SymbolSeries SymbolSeries, IFNULL(C.Series, '') Series, 'FO' Exch, S.ExchType ExchType, 'F' `Type`
               , C.Expiry, C.StrikePrice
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
          WHERE C.`Type` IN ('DD') AND C.DealerID <> '' AND S.ExchType = 'D'
            AND C.WareHouseCode = '2'
          GROUP BY C.DealerID, C.ClientCode, C.ScripCode, C.ClientName, C.ScripCodeNse, C.SymbolSeries, C.Series
                 , S.Exch, S.ExchType, C.Expiry, C.StrikePrice, S.LastRate, S.FutRate, C.AZCat
        ) AS T
    ) AS T1
    LEFT JOIN ( SELECT DealerCode, SUM(IFNULL(SpanMgn, 0)) SpanMgn, SUM(IFNULL(ExposureMgn, 0)) ExposureMgn, SUM(IFNULL(AddExpMgn, 0)) Addmgn
                FROM SpanExposureMgnDW GROUP BY DealerCode ) S ON (T1.DealerId = S.DealerCode)
    LEFT JOIN ( SELECT DealerCode, SUM(PeakSpan + PeakExposure) AS PeakMarginTotal
                FROM SpanExposureMgnDWPeak WHERE DealerCode <> '' GROUP BY DealerCode ) PK ON (T1.DealerId = PK.DealerCode)
    LEFT JOIN ( SELECT ClientCode, SUM(IFNULL(LedBal, 0)) AS LedBal
                FROM LedgerBalances GROUP BY ClientCode ) LB ON (T1.DealerId = LB.ClientCode)
    LEFT JOIN ( SELECT DealerCode, SUM(IFNULL(SpanMgn, 0)) SpanMgn, SUM(IFNULL(ExposureMgn, 0)) ExposureMgn
                FROM SpanExposureMgnRestDW GROUP BY DealerCode ) SC ON (T1.DealerId = SC.DealerCode)
  WHERE T1.BOD IS NOT NULL
  GROUP BY T1.DealerId, T1.Branch, T1.clientname, T1.ScripCodeNse, T1.Series, T1.Expiry, T1.StrikePrice
  ORDER BY T1.DealerId;
END $$

DELIMITER ;
