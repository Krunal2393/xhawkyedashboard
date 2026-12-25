import { describe, expect, it } from 'vitest';
import type { ReportRow } from '../../types/report.types';
import { buildDeltaTree, buildMainReport, buildUnderlyingReport, maxColumn, pickBranch, sumColumn, toDeltaLines, toLines } from '../reportProcessors';

describe('sumColumn / maxColumn', () => {
  const lines = toLines([{ a: 0.1, b: null }, { a: 0.2, b: 5 }, { a: 'x', b: 3 }], 't');

  it('sums without floating point drift and ignores non-numbers', () => {
    expect(sumColumn(lines, 'a')).toBe(0.3);
  });

  it('returns the largest value, or null when there is none', () => {
    expect(maxColumn(lines, 'b')).toBe(5);
    expect(maxColumn(lines, 'missing')).toBeNull();
  });
});

describe('buildMainReport', () => {
  const rows: ReportRow[] = [
    { CLIENTID: 'JVSS05', Branch: 'JVSS', Name: '', MTM: 100.5, DayPremium: 10, FOMarginUtil: 5000, Ledger: 250 },
    { CLIENTID: 'JVSS05', Branch: 'JVGC', Name: '', MTM: -40.25, DayPremium: 5, FOMarginUtil: 5000, Ledger: 250 },
    { CLIENTID: 'JVGC01', Branch: 'JVGC', Name: '', MTM: 7, DayPremium: 0, FOMarginUtil: 0, Ledger: 0 },
  ];
  const clients = buildMainReport(rows);

  it('makes one row per client and keeps the lines underneath', () => {
    expect(clients.map((client) => client.values.CLIENTID)).toEqual(['JVSS05', 'JVGC01']);
    expect(clients[0].lines).toHaveLength(2);
  });

  it('sums the line figures', () => {
    expect(clients[0].values.MTM).toBe(60.25);
    expect(clients[0].values.DayPremium).toBe(15);
  });

  it('takes per-client figures once instead of adding them per line', () => {
    expect(clients[0].values.FOMarginUtil).toBe(5000);
    expect(clients[0].values.Ledger).toBe(250);
  });

  it("prefers the client's own branch over the branch hard-coded on pledge lines", () => {
    expect(clients[0].values.Branch).toBe('JVSS');
    expect(clients[1].values.Branch).toBe('JVGC');
    expect(pickBranch(toLines([{ Branch: null }], 'x'))).toBe('');
  });
});

describe('buildUnderlyingReport', () => {
  const rows: ReportRow[] = [
    { ClientCode: 'A', SCRIPCODENSE: 'NIFTY', Series: 'CE', MTM: 10, 'Gross CE QTY': 50, SPOTpRICE: 25000, FOMARGINUTIL: 900 },
    { ClientCode: 'A', SCRIPCODENSE: 'NIFTY', Series: 'PE', MTM: -4, 'Gross PE QTY': 25, SPOTpRICE: 25000, FOMARGINUTIL: 900 },
    { ClientCode: 'B', SCRIPCODENSE: 'NIFTY', Series: 'CE', MTM: 1, 'Gross CE QTY': 75, SPOTpRICE: 25000, FOMARGINUTIL: 100 },
    { ClientCode: 'A', SCRIPCODENSE: 'SENSEX', Series: 'CE', MTM: 2, 'Gross CE QTY': 20, SPOTpRICE: 83000, FOMARGINUTIL: null },
  ];
  const underlyings = buildUnderlyingReport(rows);
  const nifty = underlyings[0];

  it('groups underlying → client → lines', () => {
    expect(underlyings.map((row) => row.values.SCRIPCODENSE)).toEqual(['NIFTY', 'SENSEX']);
    expect(nifty.clients.map((client) => client.values.ClientCode)).toEqual(['A', 'B']);
    expect(nifty.clients[0].lines).toHaveLength(2);
  });

  it('children add up to the parent', () => {
    expect(nifty.values.MTM).toBe(7);
    expect(nifty.clients[0].values.MTM).toBe(6);
    expect(nifty.values['Gross CE QTY']).toBe(125);
    expect(nifty.values.SPOTpRICE).toBe(25000);
  });

  it('counts the margin of a client once, then sums the clients', () => {
    expect(nifty.clients[0].values.FOMARGINUTIL).toBe(900);
    expect(nifty.values.FOMARGINUTIL).toBe(1000);
    expect(underlyings[1].values.FOMARGINUTIL).toBeNull();
  });
});

describe('delta positions (Sheet1 of the requirements workbook)', () => {
  // The worked example typed on the sheet: NIFTY CE 800 @ 0.36 and PE -700 @ 0.36.
  const lines = toDeltaLines([
    { BranchId: 'ABC', UCC: '12345', Underlying: 'NIFTY', Series: 'CE', StrikePrice: 26200, NetQty: 800, Delta: 0.36 },
    { BranchId: 'ABC', UCC: '12345', Underlying: 'NIFTY', Series: 'PE', StrikePrice: 25200, NetQty: -700, Delta: 0.36 },
    { BranchId: 'ABC', UCC: '12345', Underlying: 'RELIANCE', Series: '', StrikePrice: 0, NetQty: -89, Delta: 1 },
    { BranchId: 'ABC', UCC: '67890', Underlying: 'NIFTY', Series: 'CE', StrikePrice: 26000, NetQty: 50, Delta: null },
  ]);

  it('DeltaVal = NetQty × Delta, as in the sheet (288 and -252)', () => {
    expect(lines.map((line) => line.values.DeltaVal)).toEqual([288, -252, -89, null]);
  });

  it('splits the quantity into futures, calls and puts', () => {
    expect(lines[0].values).toMatchObject({ ContractType: 'CE', NetCall: 800, NetPut: 0, NetFO: 0 });
    expect(lines[1].values).toMatchObject({ ContractType: 'PE', NetCall: 0, NetPut: -700, NetFO: 0 });
    expect(lines[2].values).toMatchObject({ ContractType: 'F', NetCall: 0, NetPut: 0, NetFO: -89 });
  });

  it('branch → UCC → underlying: the sheet total of 36 for NIFTY', () => {
    const [branch] = buildDeltaTree(lines, ['BranchId', 'UCC', 'Underlying']);
    const client = branch.children[0];
    const nifty = client.children[0];
    expect(nifty.values).toMatchObject({ Underlying: 'NIFTY', DeltaVal: 36, NetQty: 100, NetCall: 800, NetPut: -700 });
    expect(client.children[1].values).toMatchObject({ Underlying: 'RELIANCE', DeltaVal: -89, NetFO: -89 });
    expect(client.values.DeltaVal).toBe(-53);
    expect(nifty.children).toEqual([]);
    expect(nifty.lines).toHaveLength(2);
  });

  it('underlying → client uses the same lines, and a missing delta adds nothing', () => {
    const tree = buildDeltaTree(lines, ['Underlying', 'UCC']);
    const nifty = tree.find((row) => row.values.Underlying === 'NIFTY')!;
    expect(nifty.values.DeltaVal).toBe(36);
    expect(nifty.values.NetCall).toBe(850);
    expect(nifty.children.map((child) => child.values.UCC)).toEqual(['12345', '67890']);
    expect(new Set(tree.flatMap((row) => row.children.map((child) => child.id))).size).toBe(3);
  });
});
