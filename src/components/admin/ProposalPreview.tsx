import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Download, Mail, MapPin, Phone, Printer, X } from 'lucide-react';
import type { CalculatorSubmission } from '../../lib/enquiries';
import { calculateFinancials, formatPayback, formatRupees } from './solarFinancials';
import ProposalCharts from './ProposalCharts';
import type { ChartData } from './ProposalCharts';

const dash = '—';
const rs = (n: number | null | undefined) => (n === null || n === undefined ? dash : formatRupees(n));
const kw = (n: number | null | undefined) => (n === null || n === undefined ? dash : `${n.toLocaleString('en-IN', { maximumFractionDigits: 2 })} kWp`);
const longDate = (iso: string) => new Date(iso).toLocaleDateString('en-IN', { day: '2-digit', month: 'long', year: 'numeric' });

const shortDate = (iso: string) => new Date(iso).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' });

const A4_W = 794; // px @96dpi
const A4_H = 1123;

const DISCLAIMER = 'Estimates are based only on the values provided and are not a guarantee of savings or subsidy approval. Actual results depend on site conditions, tariff and scheme requirements.';

/**
 * html2canvas draws text lower than the browser does, by an amount that varies per machine
 * (display scaling, fonts). `em` is measured at export time by measureTextDrift(). In the cloned DOM
 * only, each text node is wrapped in an inline <pp-t> and lifted by it so the PDF matches the preview 1:1.
 */
function liftTextForCapture(doc: Document, em: number) {
  doc.querySelectorAll<HTMLElement>('.pp-stage').forEach(el => { el.style.zoom = '1'; });
  doc.querySelectorAll<HTMLElement>('.pp-sheet').forEach(sheet => {
    const walker = doc.createTreeWalker(sheet, NodeFilter.SHOW_TEXT);
    const nodes: Text[] = [];
    while (walker.nextNode()) nodes.push(walker.currentNode as Text);
    nodes.forEach(n => {
      if (!n.nodeValue?.trim() || n.parentElement?.closest('svg')) return;
      const t = doc.createElement('pp-t');
      t.style.cssText = `position:relative;top:-${em}em`;
      n.replaceWith(t);
      t.appendChild(n);
    });
  });
}

/**
 * Measures, on this machine, how far html2canvas draws text below where the browser lays it out.
 * Renders a black 20px line box with a white "H", then compares the drawn glyph's vertical centre
 * with where the font metrics say it should be. Returns the drift in em (clamped to 0–0.4).
 */
async function measureTextDrift(html2canvas: typeof import('html2canvas').default, family: string): Promise<number> {
  const SIZE = 20;
  const font = `700 ${SIZE}px ${family}`;
  try { await document.fonts?.load(font, 'H'); } catch { /* fall through with whatever is loaded */ }
  const box = document.createElement('div');
  box.style.cssText = `position:absolute;left:-2000px;top:0;width:40px;height:${SIZE}px;background:#000;color:#fff;font:${font};line-height:${SIZE}px;text-align:center;overflow:hidden`;
  box.textContent = 'H';
  document.body.appendChild(box);
  try {
    const canvas = await html2canvas(box, { scale: 2, backgroundColor: '#000' });
    const ctx = canvas.getContext('2d');
    const m = document.createElement('canvas').getContext('2d');
    if (!ctx || !m) return 0;
    m.font = font;
    const tm = m.measureText('H');
    const fa = tm.fontBoundingBoxAscent, fd = tm.fontBoundingBoxDescent, cap = tm.actualBoundingBoxAscent;
    if (!fa || !fd) return 0;
    const expected = (SIZE - (fa + fd)) / 2 + fa - cap / 2; // glyph centre, CSS px from top
    const { data, width, height } = ctx.getImageData(0, 0, canvas.width, canvas.height);
    let top = -1, bottom = -1;
    for (let y = 0; y < height; y++) {
      let lit = false;
      for (let x = 0; x < width && !lit; x++) lit = data[(y * width + x) * 4] > 128;
      if (lit) { if (top < 0) top = y; bottom = y; }
    }
    if (top < 0) return 0;
    const measured = (top + bottom + 1) / 2 / 2; // canvas px → CSS px (scale 2)
    return Math.min(Math.max((measured - expected) / SIZE, 0), 0.4);
  } catch {
    return 0;
  } finally {
    box.remove();
  }
}

/** Captures one A4 .pp-sheet at 2x. Exported so the capture path can be tested on its own. */
export async function renderSheetCanvas(el: HTMLElement, opts: { lift?: boolean } = {}) {
  const { default: html2canvas } = await import('html2canvas');
  // Web fonts must be loaded before html2canvas measures text, or baselines drift.
  await document.fonts?.ready;
  const em = opts.lift === false ? 0 : await measureTextDrift(html2canvas, getComputedStyle(el).fontFamily);
  (window as unknown as { __ppDrift?: number }).__ppDrift = em;
  return html2canvas(el, { scale: 2, backgroundColor: '#ffffff', useCORS: true, width: A4_W, height: A4_H, windowWidth: A4_W,
    onclone: em > 0 ? (doc: Document) => liftTextForCapture(doc, em) : undefined });
}

const safeName = (s: string) => s.replace(/[^\w\- ]+/g, '').trim().replace(/\s+/g, '-') || 'Customer';

/** Uses stored financials; falls back to recomputing from the saved bills for older rows. */
function figures(r: CalculatorSubmission) {
  const f = r.eb_bills
    ? calculateFinancials({ bills: r.eb_bills.map(String), fixedCharges: String(r.monthly_fixed_charges ?? 0), installationCost: String(r.installation_cost ?? 0) })
    : null;
  return {
    annualBill: r.annual_eb_bill ?? f?.annualBill ?? null,
    monthlyAvg: r.monthly_average_bill ?? f?.monthlyAverage ?? null,
    monthlySaving: r.monthly_saving ?? f?.monthlySavings ?? null,
    annualSaving: r.annual_saving ?? f?.annualSavings ?? null,
    payback: r.payback_text ?? (f ? formatPayback(f.paybackMonths) : null) ?? (r.payback_years !== null ? `${r.payback_years} years` : null),
  };
}

/** Same numbers as the financial summary, shaped for the page-2 charts. */
function chartData(r: CalculatorSubmission): ChartData {
  const cost = r.installation_cost ?? 0;
  const f = r.eb_bills
    ? calculateFinancials({ bills: r.eb_bills.map(String), fixedCharges: String(r.monthly_fixed_charges ?? 0), installationCost: String(cost) })
    : null;
  const fin = figures(r);
  const monthlySaving = fin.monthlySaving ?? 0;
  const paybackMonths = f ? f.paybackMonths : cost > 0 && monthlySaving > 0 ? Math.round((cost / (monthlySaving * 12)) * 12) : null;
  return {
    bills: r.eb_bills ? r.eb_bills.map(b => Number(b) || 0) : [],
    monthlyAvg: fin.monthlyAvg ?? 0,
    fixed: r.monthly_fixed_charges ?? 0,
    monthlySaving,
    cost,
    paybackMonths,
  };
}

export function Page1({ r }: { r: CalculatorSubmission }) {
  const fin = figures(r);
  const name = r.customer_name ?? 'Website visitor';
  const rows: [string, string][] = [
    ['Total annual consumption', `${Math.round(r.total_units).toLocaleString('en-IN')} units`],
    ['Average daily consumption', r.average_daily_units !== null ? `${r.average_daily_units.toLocaleString('en-IN', { maximumFractionDigits: 1 })} units / day` : dash],
    ['Calculated solar capacity', kw(r.calculated_kw)],
    ['Recommended solar capacity', kw(r.recommended_kw)],
    ['Proposed system size', `${kw(r.capacity_kwp)}${r.capacity_provided ? ' (as entered)' : ''}`],
  ];
  const fRows: [string, string][] = [
    ['Annual EB bill', rs(fin.annualBill)],
    ['Monthly average bill', rs(fin.monthlyAvg)],
    ['Monthly fixed charges', rs(r.monthly_fixed_charges)],
    ['Monthly savings', rs(fin.monthlySaving)],
    ['Annual savings', rs(fin.annualSaving)],
    ['Solar installation cost', rs(r.installation_cost)],
  ];
  return (
    <div className="pp-sheet" style={{ width: A4_W, height: A4_H }}>
      <div className="pp-wm" aria-hidden="true"><img src="/enkay-icon.png" alt="" /></div>
      <div className="pp-accent" aria-hidden="true"><i /><i /></div>
      <header className="pp-head">
        <div className="pp-head-row">
          <div className="pp-head-l">
            <img className="pp-logo" src="/enkay-logo.png" alt="ENKAY Renewables Energy" />
            <p className="pp-tag"><span>Capture the Sun,</span> <b>Power Your Future</b></p>
          </div>
          <div className="pp-head-r">
            <h1>SOLAR PROPOSAL</h1>
            <p><span>Date:</span> <b>{shortDate(r.created_at)}</b><em>•</em><span>Ref:</span> <b>CALC-{String(r.id).padStart(5, '0')}</b></p>
          </div>
        </div>
        <ul className="pp-contact">
          <li><i><Phone size={12} aria-hidden="true" /></i>+91 63850 82822</li>
          <li><i><Mail size={12} aria-hidden="true" /></i>support@enkayrenewablesenergy.com</li>
          <li><i><MapPin size={12} aria-hidden="true" /></i>Aminjikarai, Chennai, Tamil Nadu, India</li>
        </ul>
      </header>

      <section className="pp-sec">
        <h2>Customer details</h2>
        <table className="pp-kv"><tbody>
          <tr><th>Name</th><td>{name}</td><th>Project type</th><td>{r.project_type === 'commercial' ? 'Commercial' : 'Residential'}</td></tr>
          <tr><th>Phone</th><td>{r.customer_phone || dash}</td><th>Location</th><td>{r.location || dash}</td></tr>
          <tr><th>Email</th><td colSpan={3}>{r.customer_email || dash}</td></tr>
        </tbody></table>
      </section>

      <section className="pp-sec">
        <h2>Recommended solar system</h2>
        <div className="pp-hero"><span>Recommended capacity</span><b>{kw(r.recommended_kw)}</b></div>
        <table className="pp-list"><tbody>{rows.map(([k, v]) => <tr key={k}><th>{k}</th><td>{v}</td></tr>)}</tbody></table>
      </section>

      <section className="pp-sec pp-nobreak">
        <h2>Meter readings &amp; EB bills</h2>
        <table className="pp-grid">
          <thead><tr><th>Period</th>{[1, 2, 3, 4, 5, 6].map(n => <th key={n}>{n}</th>)}</tr></thead>
          <tbody>
            <tr><th>Months</th>{[1, 2, 3, 4, 5, 6].map(n => <td key={n}>{n * 2 - 1}–{n * 2}</td>)}</tr>
            <tr><th>Units</th>{[0, 1, 2, 3, 4, 5].map(i => <td key={i}>{r.readings[i] ?? dash}</td>)}</tr>
            <tr><th>EB bill</th>{[0, 1, 2, 3, 4, 5].map(i => <td key={i}>{r.eb_bills ? rs(r.eb_bills[i]) : dash}</td>)}</tr>
          </tbody>
        </table>
      </section>

      <section className="pp-sec pp-nobreak">
        <h2>Financial summary</h2>
        <table className="pp-list"><tbody>{fRows.map(([k, v]) => <tr key={k}><th>{k}</th><td>{v}</td></tr>)}</tbody></table>
        <div className="pp-hero is-light"><span>Investment payback period</span><b>{fin.payback ?? 'Not applicable'}</b></div>
      </section>

      <footer className="pp-foot">
        {DISCLAIMER}
      </footer>
      <span className="pp-pageno">Page 1 of 2</span>
    </div>
  );
}

function Page2({ r }: { r: CalculatorSubmission }) {
  const fin = figures(r);
  const d = chartData(r);
  const kpis: [string, string][] = [
    ['Monthly average bill', rs(fin.monthlyAvg)],
    ['Monthly savings', rs(fin.monthlySaving)],
    ['Annual savings', rs(fin.annualSaving)],
    ['Payback period', fin.payback ?? 'Not Applicable'],
  ];
  return (
    <div className="pp-sheet pp-p2" style={{ width: A4_W, height: A4_H }}>
      <div className="pp-wm" aria-hidden="true"><img src="/enkay-icon.png" alt="" /></div>
      <div className="pp-accent" aria-hidden="true"><i /><i /></div>
      <ul className="pp-kpis">
        {kpis.map(([k, v]) => <li key={k}><span>{k}</span><b>{v}</b></li>)}
      </ul>
      <ProposalCharts d={d} />
      <footer className="pp-foot pp-foot2">{DISCLAIMER}</footer>
      <span className="pp-pageno">Page 2 of 2</span>
    </div>
  );
}

export default function ProposalPreview({ row, onClose }: { row: CalculatorSubmission; onClose: () => void }) {
  const sheetWrap = useRef<HTMLDivElement>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const name = row.customer_name ?? 'Website visitor';

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [onClose]);

  async function downloadPdf() {
    const pages = Array.from(sheetWrap.current?.querySelectorAll<HTMLElement>('.pp-sheet') ?? []);
    if (!pages.length) return;
    setBusy(true); setErr('');
    try {
      const { jsPDF } = await import('jspdf');
      const pdf = new jsPDF({ unit: 'mm', format: 'a4', orientation: 'portrait' });
      const pageW = pdf.internal.pageSize.getWidth();
      const pageH = pdf.internal.pageSize.getHeight();
      // One canvas per .pp-sheet (each is exactly A4 proportions) → exactly one PDF page each.
      for (let i = 0; i < pages.length; i++) {
        const canvas = await renderSheetCanvas(pages[i]);
        if (i > 0) pdf.addPage('a4', 'portrait');
        pdf.addImage(canvas.toDataURL('image/jpeg', 0.95), 'JPEG', 0, 0, pageW, pageH);
      }
      pdf.save(`${safeName(name)}-Solar-Proposal.pdf`);
    } catch (e) {
      console.error('PDF export failed', e);
      setErr('Could not generate the PDF. Please try again or use Print.');
    } finally {
      setBusy(false);
    }
  }

  return createPortal(
    <div className="pp-portal">
      <div className="pp-bg" onMouseDown={e => { if (e.target === e.currentTarget) onClose(); }}>
        <div className="pp-modal" role="dialog" aria-modal="true" aria-labelledby="pp-title">
          <header className="pp-bar">
            <h2 id="pp-title">Proposal Preview</h2>
            <div className="pp-actions">
              <button type="button" className="ad-btn" onClick={() => window.print()}><Printer size={16} aria-hidden="true" />Print</button>
              <button type="button" className="ad-btn is-primary" onClick={downloadPdf} disabled={busy}><Download size={16} aria-hidden="true" />{busy ? 'Preparing…' : 'Download PDF'}</button>
              <button type="button" className="ad-icon" onClick={onClose} aria-label="Close preview"><X size={18} aria-hidden="true" /></button>
            </div>
          </header>
          {err && <p className="ad-err pp-err" role="alert">{err}</p>}
          <div className="pp-scroll">
            <div className="pp-stage" ref={sheetWrap}><Page1 r={row} /><Page2 r={row} /></div>
          </div>
        </div>
      </div>
    </div>,
    document.body,
  );
}
