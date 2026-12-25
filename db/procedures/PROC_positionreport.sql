-- PROC_positionreport — MySQL 8 port of the SQL Server procedure
-- (file PROC_positionreport_new.txt). Feeds the ALL INT. POSITIONS screen:
-- one line per dealer/client + contract.
--
-- The logic is unchanged; only the dialect differs.
--
-- REVIEW items found in the original and kept as they are:
--   1. Equity rows are named by DealerID. In the supplied data the equity
--      trades (Type 'TN') carry no DealerID, so their username is blank.
--   2. The two margin joins (S, SC) are not used by any output column.
--   3. NetPrem (OptBuyPrem - OptSellPrem) is not limited to options.
--   4. A futures name is built without a space before 'FUTURES'
--      ("NIFTY 29 Dec 2026FUTURES").
--   5. @LoginId is not used.
--
-- CHANGED from the original: CLIENTNAME was a hard-coded '' there. It now
-- returns ClientName of the position rows, so the Name column can show.

DELIMITER $$

DROP PROCEDURE IF EXISTS PROC_positionreport $$

CREATE PROCEDURE PROC_positionreport(IN p_LoginId VARCHAR(10))
BEGIN
  SELECT T1.ClientCode AS username, T1.Branch AS Branch,
         (CASE WHEN CONCAT(T1.EXCHANAGE, T1.ExchType) = 'ND' THEN 'NSE FNO'
               ELSE CASE WHEN CONCAT(T1.EXCHANAGE, T1.ExchType) = 'BD' THEN 'BSE FNO' ELSE '' END END) AS SEGMENT,
         IFNULL(T1.UnderLying, '') AS UnderLying,
         IFNULL(SUM(T1.MTM), 0) AS MTM,
         IFNULL(T1.SymbolSeries, '') AS ScripName,
         IFNULL(SUM(T1.NetPosnQty), 0) AS NetPosition,
         IFNULL(SUM(T1.IntraDayNetPosnQty), 0) AS IntraDayNetPosition,
         SUM(IFNULL(S1.DELTA, 0)) AS delta,
         IFNULL(SUM(T1.DAYNETPREM), 0) AS `DAY NET PREMIUM`,
         SUM(IFNULL(T1.OptBuyPrem, 0) - IFNULL(T1.OptSellPrem, 0)) AS NetPrem,
         IFNULL(SUM(T1.DAYPREM), 0) AS `DAY PREMIUM`,
         IFNULL(MAX(T1.LastRate), 0) AS LTP,
         IFNULL(T1.StrikePrice, 0) AS StrikePrice,
         IFNULL(SUM(T1.turnover), 0) AS TURNOVER,
         IFNULL(T1.ScripCode, 0) AS ScripCode,
         IFNULL(T1.Series, '') AS SCRIP_TYPE,
         IFNULL(MAX(T1.FutRate), 0) AS `UnderLying LTP`,
         IFNULL(MAX(T1.ClientName), '') AS CLIENTNAME,
         SUM(T1.BOD) AS `Net Position CF`,
         IFNULL(T1.Series, '') AS Series,
         IFNULL(T1.InstrumentType, '') AS `Instrument Name`
  FROM
    ( SELECT T.ClientCode ClientCode, T.DealerID, T.UnderLying, T.xToken, T.InstrumentType, T.BranchId Branch, T.ScripCode
           , T.ScripCodeNse, T.SymbolSeries, T.Series, T.BOD, T.Rate, T.BuyValue, T.BuyQty, T.SellValue, T.StrikePrice, T.FutRate
           , T.SellQty, T.LastRate
           , (CASE WHEN T.`Type` = 'F' THEN (NetPosnQty * IFNULL(LastRate,0)) + SellValue - BuyValue - (BOD * Rate) ELSE 0 END) MTM
           , T.NetPosnQty, T.IntraDayNetPosnQty, T.turnover
           , (CASE WHEN (SellValue - BuyValue) < 0 THEN SellValue - BuyValue ELSE 0 END) OptBuyPrem
           , (CASE WHEN (SellValue - BuyValue) > 0 THEN SellValue - BuyValue ELSE 0 END) OptSellPrem
           , CASE WHEN T.Series IN ('CE','PE') THEN T.SellValue - T.BuyValue ELSE 0 END DAYNETPREM
           , CASE WHEN T.Series IN ('CE','PE') THEN T.BuyValue - T.SellValue ELSE 0 END DAYPREM
           , T.EXCHANAGE, T.ExchType, T.ClientName
      FROM
        (
          -- Cash segment (equity) trades
          SELECT C.DealerID ClientCode, C.DealerID, C.BranchId, C.ScripCode, C.ScripCodeNse, C.SymbolSeries SymbolSeries
               , IFNULL(C.Series, '') Series, 'C' Exch, S.ExchType ExchType, 'E' `Type`
               , C.Expiry, C.StrikePrice
               , SUM(C.BOD) BOD, MAX(C.Rate) Rate
               , SUM(C.BOD) * MAX(C.Rate) BODValue
               , SUM(CASE WHEN C.BuySell = 1 THEN C.TradeQty ELSE 0 END) BuyQty
               , SUM(CASE WHEN C.BuySell = 1 THEN (IFNULL(C.TradeQty,0) * IFNULL(C.TrdPrice,0)) ELSE 0 END) BuyValue
               , SUM(CASE WHEN C.BuySell = 2 THEN C.TradeQty ELSE 0 END) SellQty
               , SUM(CASE WHEN C.BuySell = 2 THEN (IFNULL(C.TradeQty,0) * IFNULL(C.TrdPrice,0)) ELSE 0 END) SellValue
               , IFNULL(MAX(S.LastRate),0) LastRate, C.AZCat
               , IFNULL(MAX(S.FutRate),0) FutRate
               , SUM(C.BOD + CASE WHEN C.BuySell = 0 THEN 0 ELSE ((C.BuySell + 4) DIV C.BuySell - 4) * C.TradeQty END) NetPosnQty
               , SUM(CASE WHEN C.BuySell = 0 THEN 0 ELSE ((C.BuySell + 4) DIV C.BuySell - 4) * C.TradeQty END) IntraDayNetPosnQty
               , 0 turnover
               , C.HairCutN NSEVAR, S.Exch EXCHANAGE
               , C.HairCutB BSEVAR, S.UnderLying, C.InstrumentType, C.xToken, MAX(C.ClientName) ClientName
          FROM ClientPositionDaily C
               LEFT JOIN ScripMaster S ON (C.xToken = S.ScripCode)
          WHERE C.`Type` IN ('TN','TB','DC') AND S.ExchType = 'C'
            AND C.WareHouseCode = '2'
          GROUP BY C.ClientCode, C.DealerID, C.BranchId, C.ScripCode, C.ScripCodeNse, C.SymbolSeries, C.Series, S.Exch
                 , S.ExchType, C.Expiry, C.StrikePrice, C.AZCat, C.HairCutN, C.HairCutB, S.UnderLying, C.InstrumentType, C.xToken

          UNION ALL

          -- Derivative trades of the day
          SELECT C.DealerID ClientCode, C.DealerID, C.BranchId, C.ScripCode, CASE WHEN C.ScripCodeNse = 'MINIFTY' THEN 'NIFTY' ELSE C.ScripCodeNse END ScripCodeNse
               , CASE WHEN C.AZCat = 'F' THEN CONCAT(C.SymbolSeries, ' ', DATE_FORMAT(C.Expiry, '%d %b %Y'),
                        CASE WHEN C.StrikePrice = 0 THEN 'FUTURES' ELSE CONCAT(' ', TRIM(TRAILING '.' FROM TRIM(TRAILING '0' FROM CAST(C.StrikePrice AS CHAR))), ' ', IFNULL(C.Series, '')) END)
                      ELSE C.SymbolSeries END COLLATE utf8mb4_0900_ai_ci SymbolSeries
               , IFNULL(C.Series, '') Series, 'F' Exch, S.ExchType ExchType, 'F' `Type`, C.Expiry, C.StrikePrice
               , SUM(C.BOD) BOD, MAX(C.Rate) Rate
               , SUM(C.BOD) * MAX(C.Rate) BODValue
               , SUM(CASE WHEN C.BuySell = 1 THEN C.TradeQty ELSE 0 END) BuyQty
               , SUM(CASE WHEN C.BuySell = 1 THEN (IFNULL(C.TradeQty,0) * IFNULL(C.TrdPrice,0)) ELSE 0 END) BuyValue
               , SUM(CASE WHEN C.BuySell = 2 THEN C.TradeQty ELSE 0 END) SellQty
               , SUM(CASE WHEN C.BuySell = 2 THEN (IFNULL(C.TradeQty,0) * IFNULL(C.TrdPrice,0)) ELSE 0 END) SellValue
               , IFNULL(MAX(S.LastRate),0) LastRate, C.AZCat
               , IFNULL(MAX(S.FutRate),0) FutRate
               , SUM(C.BOD + CASE WHEN C.BuySell = 0 THEN 0 ELSE ((C.BuySell + 4) DIV C.BuySell - 4) * C.TradeQty END) NetPosnQty
               , SUM(CASE WHEN C.BuySell = 0 THEN 0 ELSE ((C.BuySell + 4) DIV C.BuySell - 4) * C.TradeQty END) IntraDayNetPosnQty
               , SUM((C.TrdPrice + (CASE WHEN IFNULL(C.Series, '') <> '' THEN 0 ELSE C.StrikePrice END)) * C.TradeQty) turnover
               , C.HairCutN NSEVAR, S.Exch EXCHANAGE
               , C.HairCutB BSEVAR, S.UnderLying, C.InstrumentType, C.xToken, MAX(C.ClientName) ClientName
          FROM ClientPositionDaily C
               LEFT JOIN ScripMaster S ON (C.xToken = S.ScripCode)
          WHERE C.`Type` IN ('TD','DD','BD')
            AND C.WareHouseCode = '2'
          GROUP BY C.ClientCode, C.DealerID, C.BranchId, C.ScripCode, C.ScripCodeNse, C.SymbolSeries, C.Series, S.Exch, C.Expiry, C.StrikePrice
                 , S.LastRate, S.FutRate, C.AZCat, C.HairCutN, C.HairCutB, S.UnderLying, C.InstrumentType, S.ExchType, C.xToken

          UNION ALL

          -- Month-to-date derivative positions (pledge table)
          SELECT C.DealerID ClientCode, C.DealerID, C.BranchId, C.ScripCode, CASE WHEN C.ScripCodeNse = 'MINIFTY' THEN 'NIFTY' ELSE C.ScripCodeNse END ScripCodeNse
               , CASE WHEN C.AZCat = 'F' THEN CONCAT(C.SymbolSeries, ' ', DATE_FORMAT(C.Expiry, '%d %b %Y'),
                        CASE WHEN C.StrikePrice = 0 THEN 'FUTURES' ELSE CONCAT(' ', TRIM(TRAILING '.' FROM TRIM(TRAILING '0' FROM CAST(C.StrikePrice AS CHAR))), ' ', IFNULL(C.Series, '')) END)
                      ELSE C.SymbolSeries END COLLATE utf8mb4_0900_ai_ci SymbolSeries
               , IFNULL(C.Series, '') Series, 'F' Exch, S.ExchType ExchType, 'FO' `Type`, C.Expiry, C.StrikePrice
               , SUM(C.BOD) BOD, MAX(C.Rate) Rate
               , SUM(C.BOD) * MAX(C.Rate) BODValue
               , SUM(CASE WHEN C.BuySell = 1 THEN C.TradeQty ELSE 0 END) BuyQty
               , SUM(CASE WHEN C.BuySell = 1 THEN (IFNULL(C.TradeQty,0) * IFNULL(C.TrdPrice,0)) ELSE 0 END) BuyValue
               , SUM(CASE WHEN C.BuySell = 2 THEN C.TradeQty ELSE 0 END) SellQty
               , SUM(CASE WHEN C.BuySell = 2 THEN (IFNULL(C.TradeQty,0) * IFNULL(C.TrdPrice,0)) ELSE 0 END) SellValue
               , IFNULL(MAX(S.LastRate),0) LastRate, C.AZCat
               , IFNULL(MAX(S.FutRate),0) FutRate
               , SUM(C.BOD + CASE WHEN C.BuySell = 0 THEN 0 ELSE ((C.BuySell + 4) DIV C.BuySell - 4) * C.TradeQty END) NetPosnQty
               , SUM(CASE WHEN C.BuySell = 0 THEN 0 ELSE ((C.BuySell + 4) DIV C.BuySell - 4) * C.TradeQty END) IntraDayNetPosnQty
               , SUM((C.TrdPrice + (CASE WHEN IFNULL(C.Series, '') <> '' THEN 0 ELSE C.StrikePrice END)) * C.TradeQty) turnover
               , C.HairCutN NSEVAR, S.Exch EXCHANAGE
               , C.HairCutB BSEVAR, S.UnderLying, C.InstrumentType, C.xToken, MAX(C.ClientName) ClientName
          FROM clientpositiondaily_pledge C
               LEFT JOIN ScripMaster S ON (C.xToken = S.ScripCode)
          WHERE C.`Type` IN ('DD')
            AND C.WareHouseCode = '2'
          GROUP BY C.ClientCode, C.DealerID, C.BranchId, C.ScripCode, C.ScripCodeNse, C.SymbolSeries, C.Series, S.Exch, C.Expiry, C.StrikePrice
                 , S.LastRate, S.FutRate, C.AZCat, C.HairCutN, C.HairCutB, S.UnderLying, C.InstrumentType, S.ExchType, C.xToken
        ) AS T
    ) AS T1
    LEFT JOIN ( SELECT ClientCode, ScripName, DealerCode, SUM(IFNULL(SpanMgn, 0)) SpanMgn, SUM(IFNULL(ExposureMgn, 0)) ExposureMgn, SUM(IFNULL(AddExpMgn, 0)) Addmgn
                FROM SpanExposureMgnDW GROUP BY ClientCode, ScripName, DealerCode ) S
           ON (S.ClientCode = T1.ClientCode AND T1.ScripCodeNse = S.ScripName AND T1.DealerID = S.DealerCode)
    LEFT JOIN ( SELECT ClientCode, ScripName, DealerCode, SUM(IFNULL(SpanMgn, 0)) SpanMgn, SUM(IFNULL(ExposureMgn, 0)) ExposureMgn
                FROM SpanExposureMgnRestDW GROUP BY ClientCode, ScripName, DealerCode ) SC
           ON (SC.ClientCode = T1.ClientCode AND T1.ScripCodeNse = SC.ScripName AND T1.DealerID = SC.DealerCode)
    LEFT JOIN ( SELECT SUM(Delta) DELTA, XTOKEN FROM SpanOptions GROUP BY XTOKEN ) S1 ON (S1.XTOKEN = T1.xToken)
  GROUP BY T1.ClientCode, T1.DealerID, T1.SymbolSeries, T1.ScripCode, T1.ScripCodeNse
         , T1.Branch, T1.UnderLying, T1.StrikePrice, T1.Series, T1.InstrumentType, T1.EXCHANAGE, T1.ExchType;
END $$

DELIMITER ;
