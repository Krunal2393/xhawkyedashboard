-- Proc_deltaposition — feed for the DELTA POSITIONS screen (MySQL 8).
--
-- This report is not one of the five supplied procedures. It is the layout
-- typed on "Sheet1" of ALL REQU. TO HAWKEYE.xls:
--
--   BRANCH ID | UCC | Underlying | CE/PE/F | Expiry | Strike | NetQty | Delta
--   | DeltaVal | NetFO | NetCall | NetPut
--
--   view 1:  Branch -> UCC -> Underlying -> Contract
--   view 2:  Underlying -> Client
--
-- The procedure returns one line per branch + UCC + contract with the net
-- quantity and the delta. The browser computes the rest:
--   DeltaVal = NetQty x Delta          (sheet example: 800 x 0.36 = 288)
--   NetFO / NetCall / NetPut = NetQty of futures / calls / puts
--   every parent row = the sum of its children
--
-- Sources and rules, all taken from the supplied procedures:
--   * rows:      ClientPositionDaily, Type IN ('TD','DD','BD'), WareHouseCode
--                '2' — the derivative block of PROC_positionreport
--   * UCC:       DealerID, as in PROC_positionreport (username)
--   * NetQty:    SUM(BOD + signed TradeQty), the NetPosnQty expression
--   * Delta:     SpanOptions.Delta by token; 1 when there is no SPAN row for a
--                future (the default Proc_mwplban_rpt uses). An option with no
--                SPAN row has no delta: Delta is NULL and it adds nothing to
--                DeltaVal.
--   * MINIFTY is reported under NIFTY, as in the other procedures.
--
-- REVIEW: confirm with the business
--   1. whether carried-forward positions (Type 'F') belong in NetQty;
--   2. what the "1500" written next to the Underlying view stands for.

DELIMITER $$

DROP PROCEDURE IF EXISTS Proc_deltaposition $$

CREATE PROCEDURE Proc_deltaposition(IN p_LoginId VARCHAR(10))
BEGIN
  SELECT T.BranchId, T.UCC, T.Underlying, T.Series, T.Expiry, T.StrikePrice, T.xToken, T.InstrumentType, T.NetQty,
         CASE WHEN T.Series = ''
              THEN IFNULL((SELECT MAX(SO.Delta) FROM SpanOptions SO WHERE SO.XTOKEN = T.xToken), 1)
              ELSE (SELECT MAX(SO.Delta) FROM SpanOptions SO WHERE SO.XTOKEN = T.xToken)
         END AS Delta
  FROM (
    SELECT IFNULL(C.BranchId, '') AS BranchId,
           IFNULL(C.DealerID, '') AS UCC,
           CASE WHEN C.ScripCodeNse = 'MINIFTY' THEN 'NIFTY' ELSE C.ScripCodeNse END AS Underlying,
           IFNULL(C.Series, '') AS Series,
           C.Expiry, C.StrikePrice, C.xToken, C.InstrumentType,
           SUM(C.BOD + CASE WHEN C.BuySell = 0 THEN 0 ELSE ((C.BuySell + 4) DIV C.BuySell - 4) * C.TradeQty END) AS NetQty
    FROM ClientPositionDaily C
    WHERE C.`Type` IN ('TD', 'DD', 'BD')
      AND C.AZCat = 'F'
      AND C.WareHouseCode = '2'
    GROUP BY C.BranchId, C.DealerID, C.ScripCodeNse, C.Series, C.Expiry, C.StrikePrice, C.xToken, C.InstrumentType
    HAVING NetQty <> 0   -- a squared-off contract carries no delta
  ) AS T
  ORDER BY T.BranchId, T.UCC, T.Underlying, T.Expiry, T.StrikePrice, T.Series;
END $$

DELIMITER ;
