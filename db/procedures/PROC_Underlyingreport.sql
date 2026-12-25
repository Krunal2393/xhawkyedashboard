-- PROC_Underlyingreport — MySQL 8 port of the SQL Server procedure of the same
-- name. Feeds the UNDERLYING screen: one line per client + index contract.
-- The browser rolls the lines up to underlying, then client.
--
-- The supplied text does not compile in SQL Server, so three things had to
-- change. Everything else is unchanged; only the dialect differs.
-- CHANGED (1): the margin join compared s.scripname with t2.scripname, a column
--              T2 does not have. It now compares with T2.ScripCodeNse.
-- CHANGED (2): scripcodense was selected twice; it is returned once.
-- CHANGED (3): the join to the view VW_CDispLongShortFUT_NEW is left out. Its
--              definition was not supplied and no output column reads it.
--
-- REVIEW items found in the original and kept as they are:
--   1. Only index contracts are read (InstrumentType LIKE '%IDX%').
--   2. The day's rows are labelled Type 'F', so the intraday figures, which
--      test Type = 'TD', are always 0.
--   3. [Short Delta Adju Posn] adds ShortPut + LongPut (LongPut is also in
--      the long side); ShortCall is not in either.
--   4. Long/short "quantities" are divided by MktLot, which is the constant 1.
--   5. Spot (PreviousClose) is ScripMaster.FutRate.
--   6. MARGINUTIL and both TOTAL POS EXPO columns are the constant 0.
--   7. Lines are keyed by ClientCode, not DealerID. In the supplied data every
--      derivative trade of the day has ClientCode 90372 (the PRO account), so
--      the client level under an underlying is mostly that one code.

DELIMITER $$

DROP PROCEDURE IF EXISTS PROC_Underlyingreport $$

CREATE PROCEDURE PROC_Underlyingreport()
BEGIN
  SELECT T2.ClientCode, T2.ScripCodeNse AS SCRIPCODENSE, T2.Series, T2.Expiry, T2.StrikePrice,
         MAX(T2.Delta) AS Delta,
         IFNULL(SUM(T2.FutEqDeltaOIQTYVALUE), 0) AS `Net Fut EQ OI`,
         IFNULL(SUM(T2.M2M), 0) AS MTM,
         MAX(T2.SpotPrice) AS SPOTpRICE,
         0 AS MARGINUTIL,
         SUM(T2.`Gross FUT QTY`) AS `Gross FUT QTY`,
         SUM(T2.`Gross CE QTY`) AS `Gross CE QTY`,
         SUM(T2.`Gross PE QTY`) AS `Gross PE QTY`,
         IFNULL(SUM(T2.GrossLongDELTAVALUE1), 0) AS `Long Delta Adju Posn`,
         IFNULL(SUM(T2.GrossShortDELTAVALUE1), 0) AS `Short Delta Adju Posn`,
         IFNULL(SUM(T2.`Gross FUT QTY Value`), 0) AS `Long Fut Option`,
         SUM(T2.MonthlyM2M) AS MonthlyM2M, SUM(T2.FUTMTM) AS FUTUREMTM, SUM(T2.OPTMTM) AS OPTMTM,
         SUM(S.SPANMGN + S.EXPOSUREMGN + S.ADDEXPMGN) AS FOMARGINUTIL,
         0 AS `TOTAL POS EXPO OPT`, 0 AS `TOTAL POS EXPO FUT`,
         SUM(T2.IntradDayOptMTM) AS IntradDayOptMTM, SUM(T2.IntraFUTMTM) AS IntraFUTMTM
  FROM (
    SELECT ClientCode, ScripCodeNse, Series, Expiry, StrikePrice, xToken
         , MAX(Delta) Delta
         , MAX(PreviousClose) SpotPrice
         , SUM(LongOpt) LongOption
         , SUM(ShortOpt) ShortOption
         , (SUM(LongOpt) + SUM(ShortOpt)) * MAX(Delta) * MAX(PreviousClose) FutEqDeltaOIQTYVALUE
         , SUM(FutLongPut) + SUM(FutShortPut) `Gross FUT QTY`
         , SUM(LongCall) + SUM(ShortCall) `Gross CE QTY`
         , SUM(LongPut) + SUM(ShortPut) `Gross PE QTY`
         , (SUM(LongCall) + SUM(LongPut)) * MAX(Delta) * MAX(PreviousClose) GrossLongDELTAVALUE1
         , (SUM(ShortPut) + SUM(LongPut)) * MAX(Delta) * MAX(PreviousClose) GrossShortDELTAVALUE1
         , (SUM(FutLongPut)) * MAX(Delta) * MAX(PreviousClose) `Gross FUT QTY Value`
         , SUM(FNOMTM) - SUM(BkdFnoPL) M2M
         , SUM(MonthlyFNOMTM) - SUM(MonthlyBkdFnoPL) MonthlyM2M, SUM(FUTMTM) FUTMTM, SUM(OPTMTM) OPTMTM
         , SUM(IntraOPTMTM) IntradDayOptMTM, SUM(IntraFUTMTM) IntraFUTMTM
    FROM (
      SELECT TMCode, ClientCode, ScripCodeNse, Series, Expiry, StrikePrice
           , IFNULL(CASE WHEN Series <> '' AND NetPosnQty > 0 THEN NetPosnQty ELSE 0 END, 0) LongOpt
           , IFNULL(CASE WHEN Series <> '' AND NetPosnQty < 0 THEN NetPosnQty ELSE 0 END, 0) ShortOpt
           , IFNULL(CASE WHEN Series = 'CE' AND NetPosnQty > 0 THEN NetPosnQty / MAX(MktLot) ELSE 0 END, 0) LongCall
           , IFNULL(CASE WHEN Series = 'CE' AND NetPosnQty < 0 THEN NetPosnQty / MAX(MktLot) ELSE 0 END, 0) ShortCall
           , IFNULL(CASE WHEN Series = 'PE' AND NetPosnQty > 0 THEN NetPosnQty / MAX(MktLot) ELSE 0 END, 0) LongPut
           , IFNULL(CASE WHEN Series = 'PE' AND NetPosnQty < 0 THEN NetPosnQty / MAX(MktLot) ELSE 0 END, 0) ShortPut
           , IFNULL(CASE WHEN Series = '' AND NetPosnQty > 0 THEN NetPosnQty / MAX(MktLot) ELSE 0 END, 0) FutLongPut
           , IFNULL(CASE WHEN Series = '' AND NetPosnQty < 0 THEN NetPosnQty / MAX(MktLot) ELSE 0 END, 0) FutShortPut
           , IFNULL(SUM(BuyValue), 0) BuyValue, IFNULL(SUM(SellValue), 0) SellValue, xToken
           , MAX(DeltaFactor) Delta, MAX(PreviousClose) PreviousClose
           , SUM(CASE WHEN `Type` IN ('F') THEN NetPosnQty * IFNULL(LastRate,0) + SellValue - BuyValue - (BOD * Rate) ELSE 0 END) FNOMTM
           , SUM(CASE WHEN `Type` IN ('F') AND Series = '' THEN NetPosnQty * IFNULL(LastRate,0) + SellValue - BuyValue - (BOD * Rate) ELSE 0 END) FUTMTM
           , SUM(CASE WHEN `Type` IN ('F') AND Series <> '' THEN NetPosnQty * IFNULL(LastRate,0) + SellValue - BuyValue - (BOD * Rate) ELSE 0 END) OPTMTM
           , SUM(CASE WHEN `Type` IN ('TD') AND Series <> '' THEN NetPosnQty * IFNULL(LastRate,0) + SellValue - BuyValue - (BOD * Rate) ELSE 0 END) IntraOPTMTM
           , SUM(CASE WHEN `Type` IN ('TD') AND Series = '' THEN NetPosnQty * IFNULL(LastRate,0) + SellValue - BuyValue - (BOD * Rate) ELSE 0 END) IntraFUTMTM
           , SUM(CASE WHEN `Type` IN ('F', 'TD') THEN LEAST(CASE WHEN BOD > 0 THEN BOD ELSE 0 END + BuyQty, CASE WHEN BOD < 0 THEN -1 * BOD ELSE 0 END + SellQty)
                 * ((CASE WHEN (CASE WHEN BOD < 0 THEN -1 * BOD ELSE 0 END + SellQty) IS NULL OR (CASE WHEN BOD < 0 THEN -1 * BOD ELSE 0 END + SellQty) = 0 THEN 0 ELSE (CASE WHEN BOD < 0 THEN -1 * BODValue ELSE 0 END + SellValue) / (CASE WHEN BOD < 0 THEN -1 * BOD ELSE 0 END + SellQty) END)
                  - (CASE WHEN (CASE WHEN BOD > 0 THEN BOD ELSE 0 END + BuyQty) IS NULL OR (CASE WHEN BOD > 0 THEN BOD ELSE 0 END + BuyQty) = 0 THEN 0 ELSE (CASE WHEN BOD > 0 THEN BODValue ELSE 0 END + BuyValue) / (CASE WHEN BOD > 0 THEN BOD ELSE 0 END + BuyQty) END)) ELSE 0 END) BkdFnoPL
           , SUM(CASE WHEN `Type` IN ('FO') THEN NetPosnQty * IFNULL(LastRate,0) + SellValue - BuyValue - (BOD * Rate) ELSE 0 END) MonthlyFNOMTM
           , SUM(CASE WHEN `Type` IN ('FO') THEN LEAST(CASE WHEN BOD > 0 THEN BOD ELSE 0 END + BuyQty, CASE WHEN BOD < 0 THEN -1 * BOD ELSE 0 END + SellQty)
                 * ((CASE WHEN (CASE WHEN BOD < 0 THEN -1 * BOD ELSE 0 END + SellQty) IS NULL OR (CASE WHEN BOD < 0 THEN -1 * BOD ELSE 0 END + SellQty) = 0 THEN 0 ELSE (CASE WHEN BOD < 0 THEN -1 * BODValue ELSE 0 END + SellValue) / (CASE WHEN BOD < 0 THEN -1 * BOD ELSE 0 END + SellQty) END)
                  - (CASE WHEN (CASE WHEN BOD > 0 THEN BOD ELSE 0 END + BuyQty) IS NULL OR (CASE WHEN BOD > 0 THEN BOD ELSE 0 END + BuyQty) = 0 THEN 0 ELSE (CASE WHEN BOD > 0 THEN BODValue ELSE 0 END + BuyValue) / (CASE WHEN BOD > 0 THEN BOD ELSE 0 END + BuyQty) END)) ELSE 0 END) MonthlyBkdFnoPL
      FROM
        (
          SELECT C.TMCode, C.ClientCode, C.ScripCodeNse, IFNULL(C.Series, '') Series, C.StrikePrice, 'F' `Type`, C.Expiry
               , SUM(C.BOD) BOD
               , MAX(C.Rate) Rate, SUM(C.BOD) * MAX(C.Rate) BODValue
               , SUM(CASE WHEN C.BuySell = 1 THEN IFNULL(C.TradeQty,0) ELSE 0 END) BuyQty
               , SUM(CASE WHEN C.BuySell = 2 THEN IFNULL(C.TradeQty,0) ELSE 0 END) SellQty
               , SUM(C.BOD + CASE WHEN C.BuySell = 0 THEN 0 ELSE ((C.BuySell + 4) DIV C.BuySell - 4) * C.TradeQty END) NetPosnQty
               , SUM(CASE WHEN C.BOD > 0 THEN C.BOD * S.LastRate ELSE 0 END)
                 + SUM(CASE WHEN C.BuySell = 1 THEN (IFNULL(C.TradeQty,0) * (C.StrikePrice + IFNULL(S.LastRate,0))) ELSE 0 END) BuyValue
               , SUM(CASE WHEN C.BOD < 0 THEN C.BOD * S.LastRate ELSE 0 END)
                 + SUM(CASE WHEN C.BuySell = 2 THEN (IFNULL(C.TradeQty,0) * (C.StrikePrice + IFNULL(S.LastRate,0))) ELSE 0 END) SellValue
               , 1 MktLot, C.xToken, S.FutRate, R.DeltaFactor, S.LastRate
               , MAX(IFNULL(S.FutRate,0)) PreviousClose
          FROM ClientPositionDaily C
               LEFT JOIN ScripMaster S ON (C.xToken = S.ScripCode)
               LEFT JOIN Contract_Delta R ON (C.xToken = R.xToken)
          WHERE C.`Type` IN ('DD','TD','BD') AND S.ExchType = 'D'
            AND C.InstrumentType LIKE '%IDX%'
          GROUP BY C.TMCode, C.ClientCode, C.ScripCodeNse, C.Series, C.StrikePrice, C.Expiry, C.xToken
                 , S.FutRate, R.DeltaFactor, S.LastRate
          HAVING SUM(C.BOD + CASE WHEN C.BuySell = 0 THEN 0 ELSE ((C.BuySell + 4) DIV C.BuySell - 4) * C.TradeQty END) <> 0

          UNION ALL

          SELECT C.TMCode, C.ClientCode, C.ScripCodeNse, IFNULL(C.Series, '') Series, C.StrikePrice, 'FO' `Type`, C.Expiry
               , SUM(C.BOD) BOD
               , MAX(C.Rate) Rate, SUM(C.BOD) * MAX(C.Rate) BODValue
               , SUM(CASE WHEN C.BuySell = 1 THEN IFNULL(C.TradeQty,0) ELSE 0 END) BuyQty
               , SUM(CASE WHEN C.BuySell = 2 THEN IFNULL(C.TradeQty,0) ELSE 0 END) SellQty
               , SUM(C.BOD + CASE WHEN C.BuySell = 0 THEN 0 ELSE ((C.BuySell + 4) DIV C.BuySell - 4) * C.TradeQty END) NetPosnQty
               , SUM(CASE WHEN C.BOD > 0 THEN C.BOD * S.LastRate ELSE 0 END)
                 + SUM(CASE WHEN C.BuySell = 1 THEN (IFNULL(C.TradeQty,0) * (C.StrikePrice + IFNULL(S.LastRate,0))) ELSE 0 END) BuyValue
               , SUM(CASE WHEN C.BOD < 0 THEN C.BOD * S.LastRate ELSE 0 END)
                 + SUM(CASE WHEN C.BuySell = 2 THEN (IFNULL(C.TradeQty,0) * (C.StrikePrice + IFNULL(S.LastRate,0))) ELSE 0 END) SellValue
               , 1 MktLot, C.xToken, S.FutRate, R.DeltaFactor, S.LastRate
               , MAX(IFNULL(S.FutRate,0)) PreviousClose
          FROM clientpositiondaily_pledge C
               LEFT JOIN ScripMaster S ON (C.xToken = S.ScripCode)
               LEFT JOIN Contract_Delta R ON (C.xToken = R.xToken)
          WHERE C.`Type` IN ('DD') AND S.ExchType = 'D'
            AND C.InstrumentType LIKE '%IDX%'
          GROUP BY C.TMCode, C.ClientCode, C.ScripCodeNse, C.Series, C.StrikePrice, C.Expiry, C.xToken
                 , S.FutRate, R.DeltaFactor, S.LastRate
          HAVING SUM(C.BOD + CASE WHEN C.BuySell = 0 THEN 0 ELSE ((C.BuySell + 4) DIV C.BuySell - 4) * C.TradeQty END) <> 0
        ) AS T
      GROUP BY TMCode, ClientCode, ScripCodeNse, Series, NetPosnQty, Expiry, StrikePrice, xToken
    ) AS T1
    GROUP BY ClientCode, ScripCodeNse, Series, Expiry, StrikePrice, xToken
  ) AS T2
  LEFT JOIN ( SELECT ClientCode, ScripName, SUM(SpanMgn) SPANMGN, SUM(ExposureMgn) EXPOSUREMGN, SUM(AddExpMgn) ADDEXPMGN
              FROM SpanExposureMgnDW GROUP BY ClientCode, ScripName ) AS S
         ON (S.ClientCode = T2.ClientCode AND S.ScripName = T2.ScripCodeNse)   -- CHANGED (1)
  GROUP BY T2.ClientCode, T2.ScripCodeNse, T2.Series, T2.Expiry, T2.StrikePrice;
END $$

DELIMITER ;
