import { formatPayback, formatRupees } from './solarFinancials';
import { axisLabel, niceMax } from './SolarFinancialCharts';

/**
 * Static (print / PDF safe) versions of the three Solar Financial Analytics charts.
 * Plain inline SVG with presentation attributes only — no CSS classes, hover, tooltips or
 * animation — so html2canvas and window.print() render complete bars, lines and labels.
 */
export interface ChartData {
  bills: number[];          // 6 bi-monthly EB bills (may be empty for old rows)
  monthlyAvg: number;
  fixed: number;
  monthlySaving: number;
  cost: number;
  paybackMonths: number | null;
}

const FONT = "Inter, Manrope, Arial, sans-serif";
const INK = '#0B3D2E', MUTED = '#64748b', GRID = '#d6e7dc', GOLD = '#eab308';
const M = { l: 52, r: 14, t: 30, b: 58 };

function Defs({ p }: { p: string }) {
  const g = (id: string, a: string, b: string) => (
    <linearGradient id={`${p}-${id}`} x1="0" x2="0" y1="0" y2="1">
      <stop offset="0" stopColor={a} /><stop offset="1" stopColor={b} />
    </linearGradient>
  );
  return (
    <defs>
      {g('dark', '#2a7a52', '#0B3D2E')}
      {g('green', '#4ade80', '#16A34A')}
      {g('gold', '#fde68a', '#eab308')}
      <linearGradient id={`${p}-area`} x1="0" x2="0" y1="0" y2="1">
        <stop offset="0" stopColor="#16A34A" stopOpacity=".32" /><stop offset="1" stopColor="#16A34A" stopOpacity=".02" />
      </linearGradient>
    </defs>
  );
}

function Frame({ w, h, max, yTitle, xTitle }: { w: number; h: number; max: number; yTitle: string; xTitle: string }) {
  const iw = w - M.l - M.r, ih = h - M.t - M.b;
  return (
    <g fontFamily={FONT}>
      <rect x={M.l} y={M.t} width={iw} height={ih} fill="#f7fcf9" />
      {[0, 1, 2, 3, 4].map(i => {
        const y = M.t + ih - (ih * i) / 4;
        return (
          <g key={i}>
            <line x1={M.l} x2={w - M.r} y1={y} y2={y} stroke={i === 0 ? '#9fc4af' : GRID} strokeWidth={i === 0 ? 1.2 : 1} strokeDasharray={i === 0 ? undefined : '3 3'} />
            <text x={M.l - 7} y={y + 3.5} textAnchor="end" fontSize={9.5} fill={MUTED}>{axisLabel((max * i) / 4)}</text>
          </g>
        );
      })}
      <text transform={`translate(12 ${M.t + ih / 2}) rotate(-90)`} textAnchor="middle" fontSize={10} fontWeight={700} fill={INK}>{yTitle}</text>
      <text x={M.l + iw / 2} y={h - 8} textAnchor="middle" fontSize={10} fontWeight={700} fill={INK}>{xTitle}</text>
    </g>
  );
}

interface BarItem { lines: string[]; value: number; fill: 'dark' | 'green' | 'gold'; }

function BarChart({ p, w, h, bars, yTitle, xTitle, avgLine }: {
  p: string; w: number; h: number; bars: BarItem[]; yTitle: string; xTitle: string; avgLine?: number;
}) {
  const iw = w - M.l - M.r, ih = h - M.t - M.b;
  const max = niceMax(Math.max(...bars.map(b => b.value), avgLine ?? 0, 0));
  const slot = iw / bars.length;
  const bw = Math.min(slot * 0.58, 62);
  const small = bars.length > 3;
  const yOf = (v: number) => M.t + ih - (Math.max(v, 0) / max) * ih;
  return (
    <svg viewBox={`0 0 ${w} ${h}`} width="100%" role="img" aria-label={bars.map(b => `${b.lines.join(' ')}: ${formatRupees(b.value)}`).join(', ')}>
      <Defs p={p} />
      <Frame w={w} h={h} max={max} yTitle={yTitle} xTitle={xTitle} />
      {avgLine !== undefined && avgLine > 0 && (
        <line x1={M.l} x2={w - M.r} y1={yOf(avgLine)} y2={yOf(avgLine)} stroke={GOLD} strokeWidth={1.6} strokeDasharray="6 4" />
      )}
      <g fontFamily={FONT}>
        {bars.map((b, i) => {
          const x = M.l + slot * i + (slot - bw) / 2;
          const y = yOf(b.value);
          const bh = Math.max(M.t + ih - y, 0);
          return (
            <g key={i}>
              {bh > 0 && <rect x={x} y={y} width={bw} height={bh} rx={5} fill={`url(#${p}-${b.fill})`} />}
              <text x={x + bw / 2} y={Math.max(y - 6, 12)} textAnchor="middle" fontSize={small ? 9.5 : 12} fontWeight={800} fill={INK}>{formatRupees(b.value)}</text>
              {b.lines.map((ln, k) => (
                <text key={k} x={x + bw / 2} y={M.t + ih + 15 + k * 12} textAnchor="middle" fontSize={small ? 9.5 : 10.5} fontWeight={k === 0 ? 700 : 500} fill={k === 0 ? INK : MUTED}>{ln}</text>
              ))}
            </g>
          );
        })}
      </g>
    </svg>
  );
}

function RecoveryChart({ p, w, h, d }: { p: string; w: number; h: number; d: ChartData }) {
  const iw = w - M.l - M.r, ih = h - M.t - M.b;
  const beMonths = d.paybackMonths ?? 0;
  const span = Math.max(12, Math.ceil((beMonths * 1.3) / 6) * 6);
  const end = d.monthlySaving * span;
  const max = niceMax(Math.max(d.cost, end) * 1.05);
  const sx = (m: number) => M.l + (m / span) * iw;
  const sy = (v: number) => M.t + ih - (v / max) * ih;
  const bx = sx(beMonths), by = sy(d.cost);
  const bl = `Break-even · ${formatPayback(d.paybackMonths)}`;
  const blW = bl.length * 6.2 + 20;
  const blX = Math.min(Math.max(bx, M.l + blW / 2 + 4), w - M.r - blW / 2 - 4);
  const ticks = 6;
  return (
    <svg viewBox={`0 0 ${w} ${h}`} width="100%" role="img" aria-label={`Cumulative savings reach the ${formatRupees(d.cost)} investment after ${formatPayback(d.paybackMonths)}.`}>
      <Defs p={p} />
      <Frame w={w} h={h} max={max} yTitle="Amount (₹)" xTitle="Years after installation" />
      <g fontFamily={FONT}>
        <polygon fill={`url(#${p}-area)`} points={`${sx(0)},${sy(0)} ${sx(span)},${sy(end)} ${sx(span)},${sy(0)}`} />
        <line x1={M.l} x2={w - M.r} y1={by} y2={by} stroke="#dc2626" strokeWidth={1.6} strokeDasharray="6 4" />
        <text x={M.l + 8} y={by - 7} fontSize={10.5} fontWeight={800} fill="#b91c1c">Installation cost {formatRupees(d.cost)}</text>
        <line x1={bx} x2={bx} y1={by} y2={sy(0)} stroke={INK} strokeWidth={1.2} strokeDasharray="3 3" />
        <line x1={sx(0)} y1={sy(0)} x2={sx(span)} y2={sy(end)} stroke="#16A34A" strokeWidth={3.2} strokeLinecap="round" />
        <circle cx={sx(span)} cy={sy(end)} r={4.5} fill="#16A34A" stroke="#fff" strokeWidth={1.5} />
        <text x={sx(span) - 8} y={sy(end) - 10} textAnchor="end" fontSize={10.5} fontWeight={800} fill={INK}>{formatRupees(end)} saved</text>
        <circle cx={bx} cy={by} r={7} fill={GOLD} stroke={INK} strokeWidth={2} />
        <rect x={blX - blW / 2} y={by + 14} width={blW} height={20} rx={10} fill="#fff" stroke="#16A34A" strokeWidth={1.2} />
        <text x={blX} y={by + 28} textAnchor="middle" fontSize={10.5} fontWeight={800} fill={INK}>{bl}</text>
        {Array.from({ length: ticks + 1 }, (_, i) => {
          const m = (span * i) / ticks;
          return <text key={i} x={sx(m)} y={M.t + ih + 16} textAnchor="middle" fontSize={9.5} fill={MUTED}>{+(m / 12).toFixed(1)}y</text>;
        })}
      </g>
    </svg>
  );
}

function Legend({ items }: { items: { label: string; color: string; dashed?: boolean; line?: boolean }[] }) {
  return (
    <div className="pp-legend">
      {items.map(i => (
        <span key={i.label}>
          <i style={i.line
            ? { background: 'none', borderTop: `3px ${i.dashed ? 'dashed' : 'solid'} ${i.color}`, height: 0, borderRadius: 0 }
            : { background: i.color }} />
          {i.label}
        </span>
      ))}
    </div>
  );
}

function Card({ title, sub, legend, wide, children }: { title: string; sub: string; legend?: React.ReactNode; wide?: boolean; children: React.ReactNode }) {
  return (
    <section className={`pp-card${wide ? ' is-wide' : ''}`}>
      <header>
        <div><h3>{title}</h3><p>{sub}</p></div>
        {legend}
      </header>
      {children}
    </section>
  );
}

export default function ProposalCharts({ d }: { d: ChartData }) {
  const hasBills = d.bills.length > 0 && d.bills.some(b => b > 0);
  const billAvg = hasBills ? d.bills.reduce((s, b) => s + b, 0) / d.bills.length : 0;
  const recoveryOk = d.paybackMonths !== null && d.cost > 0 && d.monthlySaving > 0;

  return (
    <div className="pp-charts">
      <div className="pp-chart-row">
        <Card title="Bill Trend" sub="Bi-monthly EB bill · Periods 1–6"
          legend={<Legend items={[{ label: 'EB bill', color: '#16A34A' }, { label: 'Average', color: GOLD, line: true, dashed: true }]} />}>
          {hasBills ? (
            <BarChart p="pp-c1" w={366} h={282} yTitle="EB bill (₹)" xTitle="Bi-monthly period" avgLine={billAvg}
              bars={d.bills.map((v, i) => ({ lines: [`P${i + 1}`, `M ${i * 2 + 1}–${i * 2 + 2}`], value: v, fill: 'green' as const }))} />
          ) : <p className="pp-empty">EB bill details were not saved for this calculation.</p>}
        </Card>
        <Card title="Savings Comparison" sub="Monthly bill vs. fixed charges vs. savings"
          legend={<Legend items={[{ label: 'Bill', color: INK }, { label: 'Fixed', color: GOLD }, { label: 'Savings', color: '#16A34A' }]} />}>
          <BarChart p="pp-c2" w={366} h={282} yTitle="Amount per month (₹)" xTitle="Monthly figures"
            bars={[
              { lines: ['Average', 'Bill'], value: d.monthlyAvg, fill: 'dark' },
              { lines: ['Fixed', 'Charges'], value: d.fixed, fill: 'gold' },
              { lines: ['Monthly', 'Savings'], value: d.monthlySaving, fill: 'green' },
            ]} />
        </Card>
      </div>
      <Card wide title="Investment Recovery" sub="Cumulative savings vs. solar installation cost"
        legend={recoveryOk ? <Legend items={[{ label: 'Cumulative savings', color: '#16A34A', line: true }, { label: 'Installation cost', color: '#dc2626', line: true, dashed: true }]} /> : undefined}>
        {recoveryOk
          ? <RecoveryChart p="pp-c3" w={746} h={330} d={d} />
          : <p className="pp-empty is-lg">Investment recovery is not applicable — a solar installation cost has not been entered, or the savings do not exceed the fixed charges.</p>}
      </Card>
    </div>
  );
}
