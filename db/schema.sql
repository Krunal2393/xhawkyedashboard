-- Hawkeye reporting schema (MySQL 8).
-- Source: SQL Server tables read by Proc_mwplban_rpt.
-- Column names are kept identical to SQL Server so the procedures port 1:1.
-- Code-like columns (client, dealer, member, order numbers) are VARCHAR so
-- values such as '90372' and 'M001' compare as text, exactly as they are joined.

CREATE TABLE IF NOT EXISTS ClientPositionDaily (
  Id             BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  BranchId       VARCHAR(20)    NULL,
  ClientCode     VARCHAR(20)    NULL,
  ScripCode      INT            NULL,
  ScripCodeNse   VARCHAR(50)    NULL,
  SymbolSeries   VARCHAR(100)   NULL,
  Series         VARCHAR(10)    NULL,
  InstrumentType VARCHAR(10)    NULL,
  Expiry         DATETIME       NULL,
  StrikePrice    DECIMAL(18,4)  NULL,
  BOD            DECIMAL(20,4)  NULL,
  Rate           DECIMAL(20,4)  NULL,
  Amount         DECIMAL(24,4)  NULL,
  DataDt         DATETIME(3)    NULL,
  `Type`         VARCHAR(5)     NULL,
  ClientName     VARCHAR(100)   NULL,
  Category       VARCHAR(20)    NULL,
  BuySell        TINYINT        NULL,
  TradeQty       DECIMAL(20,4)  NULL,
  TrdPrice       DECIMAL(20,4)  NULL,
  OrderNo        VARCHAR(40)    NULL,
  OrderTime      DATETIME(3)    NULL,
  TradeNo        VARCHAR(40)    NULL,
  OrdTrdNo       VARCHAR(60)    NULL,
  AZCat          CHAR(1)        NULL,
  Bonus          DECIMAL(20,4)  NULL,
  TerminalID     VARCHAR(20)    NULL,
  WareHouseCode  VARCHAR(10)    NULL,
  TMCode         VARCHAR(20)    NULL,
  HairCutN       DECIMAL(10,4)  NULL,
  HairCutB       DECIMAL(10,4)  NULL,
  NNFCode        VARCHAR(20)    NULL,
  DealerID       VARCHAR(20)    NULL,
  TrdTime        DATETIME(3)    NULL,
  xToken         INT            NULL,
  ExchHairCutN   DECIMAL(10,4)  NULL,
  ExchHairCutB   DECIMAL(10,4)  NULL,
  BranchName     VARCHAR(100)   NULL,
  POA            VARCHAR(10)    NULL,
  Product        VARCHAR(20)    NULL,
  KEY ix_cpd_scrip (ScripCodeNse, `Type`),
  KEY ix_cpd_token (xToken),
  KEY ix_cpd_client (ClientCode)
);

-- Same layout as ClientPositionDaily; read by the other Hawkeye reports.
CREATE TABLE IF NOT EXISTS clientpositiondaily_pledge LIKE ClientPositionDaily;

CREATE TABLE IF NOT EXISTS MWPLBASEPOS02 (
  Id                BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  `Date`            DATE           NULL,
  CLEARING_MBR_CODE VARCHAR(20)    NULL,
  TRADING_MBR_CODE  VARCHAR(20)    NULL,
  CLIENT_CODE       VARCHAR(20)    NULL,
  INSTRUMENT_TYPE   VARCHAR(10)    NULL,
  SYMBOL            VARCHAR(50)    NULL,
  EXPIRY_DATE       DATETIME       NULL,
  STRIKE_PRICE      DECIMAL(18,4)  NULL,
  OPTION_TYPE       VARCHAR(10)    NULL,
  NET_POSITION      DECIMAL(20,4)  NULL,
  xtoken            INT            NULL,
  KEY ix_mwpl_symbol (SYMBOL),
  KEY ix_mwpl_token (xtoken)
);

CREATE TABLE IF NOT EXISTS SpanOptions (
  Id          BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  PfCode      VARCHAR(50)    NULL,
  Expiry      DATETIME       NULL,
  ContractID  INT            NULL,
  OptionType  CHAR(1)        NULL,
  StrikePrice DECIMAL(18,4)  NULL,
  Premium     DECIMAL(20,4)  NULL,
  Delta       DECIMAL(10,4)  NULL,
  Volatility  DECIMAL(10,4)  NULL,
  XTOKEN      INT            NULL,
  FileName    VARCHAR(100)   NULL,
  SessionID   VARCHAR(40)    NULL,
  Datadt      DATETIME(3)    NULL,
  KEY ix_span_token (XTOKEN)
);

-- Only the columns Proc_mwplban_rpt reads. No data was supplied for this table:
-- extend it to the full SQL Server definition when the real export is available.
CREATE TABLE IF NOT EXISTS ScripMaster (
  ScripCode INT            NOT NULL,
  `Name`    VARCHAR(100)   NULL,
  ExchType  CHAR(1)        NULL,   -- 'C' cash, 'D' derivatives
  Exch      CHAR(1)        NULL,   -- 'N' NSE
  Series    VARCHAR(10)    NULL,
  LastRate  DECIMAL(20,4)  NULL,
  FutRate    DECIMAL(20,4) NULL,   -- price of the underlying
  UnderLying VARCHAR(50)   NULL,
  KEY ix_scrip_code (ScripCode),
  KEY ix_scrip_name (`Name`, ExchType, Exch)
);

-- Scrips currently in the MWPL ban period (TYPE = 'X'). No data was supplied.
CREATE TABLE IF NOT EXISTS BANScrips (
  ScripName VARCHAR(50) NOT NULL,
  `Type`    CHAR(1)     NOT NULL,
  PRIMARY KEY (ScripName, `Type`)
);

-- ---------------------------------------------------------------------------
-- Tables read by the other four Hawkeye reports (Main, Position, Scenario,
-- Underlying). No export was supplied for any of them: the columns below are
-- exactly the ones the procedures read. Extend them to the full SQL Server
-- definitions when the real exports are available.
-- Names are written one way everywhere (MySQL table names are case-sensitive
-- on Linux, unlike SQL Server).
-- ---------------------------------------------------------------------------

-- Span + exposure margin per client / scrip / dealer.
CREATE TABLE IF NOT EXISTS SpanExposureMgnDW (
  Id          BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  ClientCode  VARCHAR(20)   NULL,
  DealerCode  VARCHAR(20)   NULL,
  ScripName   VARCHAR(50)   NULL,
  SpanMgn     DECIMAL(24,4) NULL,
  ExposureMgn DECIMAL(24,4) NULL,
  AddExpMgn   DECIMAL(24,4) NULL,
  KEY ix_semdw_dealer (DealerCode),
  KEY ix_semdw_client (ClientCode, ScripName)
);

CREATE TABLE IF NOT EXISTS SpanExposureMgnRestDW (
  Id          BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  ClientCode  VARCHAR(20)   NULL,
  DealerCode  VARCHAR(20)   NULL,
  ScripName   VARCHAR(50)   NULL,
  SpanMgn     DECIMAL(24,4) NULL,
  ExposureMgn DECIMAL(24,4) NULL,
  KEY ix_semrest_dealer (DealerCode),
  KEY ix_semrest_client (ClientCode, ScripName)
);

CREATE TABLE IF NOT EXISTS SpanExposureMgnDWPeak (
  Id           BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  ClientCode   VARCHAR(20)   NULL,
  DealerCode   VARCHAR(20)   NULL,
  PeakSpan     DECIMAL(24,4) NULL,
  PeakExposure DECIMAL(24,4) NULL,
  KEY ix_sempeak_dealer (DealerCode)
);

CREATE TABLE IF NOT EXISTS LedgerBalances (
  Id         BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  ClientCode VARCHAR(20)   NULL,
  LedBal     DECIMAL(24,4) NULL,
  KEY ix_ledger_client (ClientCode)
);

-- Delta per contract, read by PROC_Underlyingreport.
CREATE TABLE IF NOT EXISTS Contract_Delta (
  xToken      INT           NOT NULL,
  DeltaFactor DECIMAL(10,4) NULL,
  KEY ix_cdelta_token (xToken)
);

-- DEMO only: family, zone and deposit per client for the Scenario screen. No
-- supplied table has these, so "npm run db:demo" invents them here. Empty
-- when only real data is loaded (the columns are then blank, as before).
CREATE TABLE IF NOT EXISTS DemoClientInfo (
  ClientCode VARCHAR(20)   NOT NULL PRIMARY KEY,
  Family     VARCHAR(60)   NOT NULL,
  Zone       VARCHAR(20)   NOT NULL,
  Deposit    DECIMAL(18,2) NOT NULL
);

-- DEMO only: Id of the ClientPositionDaily rows whose WareHouseCode
-- "npm run db:demo" changed from 1 to 2, so --remove can put them back.
CREATE TABLE IF NOT EXISTS DemoWarehouseRows (
  Id BIGINT UNSIGNED NOT NULL PRIMARY KEY
);

-- What "npm run db:demo" filled with demo values (see db/seed-demo.mjs).
-- Empty when only real data is loaded. The API reads it to say "demo data".
CREATE TABLE IF NOT EXISTS DemoData (
  Item      VARCHAR(30)  NOT NULL PRIMARY KEY,
  Detail    VARCHAR(400) NOT NULL,
  CreatedAt DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP
);
