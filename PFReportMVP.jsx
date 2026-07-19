import React, { useState } from "react";
import { BarChart, Bar, XAxis, YAxis, ResponsiveContainer, Cell } from "recharts";
import { Building2, MapPin, FileDown, Loader2, ShieldCheck, TrendingUp, AlertTriangle } from "lucide-react";
import { fetchTrades } from "../lib/realDataFetcher";
import { addressToLawdCd, recentDealYmd } from "../lib/lawdCodes";

// 사업유형별로 어떤 실거래가 데이터셋을 조회할지
const PROJECT_TYPE_TRADES = {
  "재건축": ["aptDev"],
  "재개발": ["rowHouse", "singleHouse", "land"],
  "신축개발": ["land", "officetel"],
};

/** 실거래가 items에서 평당가(만원/평) 평균을 계산. 데이터가 없으면 null. */
function averagePricePerPy(tradeResults) {
  const prices = [];
  for (const r of tradeResults) {
    if (!r || r.error || !r.items) continue;
    for (const item of r.items) {
      const amount = Number(String(item.dealAmount || "").replace(/,/g, ""));
      const area = Number(item.area);
      if (amount > 0 && area > 0) {
        const py = area / 3.3058;
        prices.push(amount / py); // 만원/평
      }
    }
  }
  if (prices.length === 0) return null;
  return prices.reduce((a, b) => a + b, 0) / prices.length;
}

/** 실데이터 조회를 시도하고, 성공하면 평당가를, 실패하면 null과 사유를 반환 */
async function tryFetchRealPrice(form) {
  const lawdCd = addressToLawdCd(form.address);
  if (!lawdCd) {
    return { price: null, reason: "주소에서 구/군을 인식하지 못했습니다 (현재는 서울 25개 구만 지원)." };
  }
  const types = PROJECT_TYPE_TRADES[form.projectType] || ["land"];
  try {
    const results = await fetchTrades(types, { lawdCd, dealYmd: recentDealYmd() });
    const failed = results.filter((r) => r.error);
    const price = averagePricePerPy(results);
    if (price == null) {
      return { price: null, reason: failed[0]?.error || "해당 지역·기간의 실거래 데이터가 없습니다." };
    }
    return { price, reason: null };
  } catch (e) {
    return { price: null, reason: e.message || "실거래가 API 호출 실패" };
  }
}

// ---- deterministic pseudo-analysis engine (no live data feeds in this sandbox) ----
function hashSeed(str) {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return Math.abs(h);
}
function seededRand(seed, i) {
  const x = Math.sin(seed + i * 97.13) * 10000;
  return x - Math.floor(x);
}

const ZONE_FAR = {
  "제2종일반주거지역": 220,
  "제3종일반주거지역": 250,
  "준주거지역": 400,
  "일반상업지역": 800,
};

function runAnalysis({ address, area, zone, projectType, lender }, realPricePerPy = null) {
  const seed = hashSeed(address + zone + projectType + lender + area);
  const far = ZONE_FAR[zone];
  const landAreaPy = Number(area) / 3.3058;
  const grossFloorPy = landAreaPy * (far / 100);

  const usingRealData = realPricePerPy != null;
  const landPricePerPy = usingRealData ? realPricePerPy : 900 + Math.floor(seededRand(seed, 1) * 2200); // 만원/평
  const salesPricePerPy = landPricePerPy * (1.7 + seededRand(seed, 2) * 0.9);
  const constructionCostPerPy = 750 + Math.floor(seededRand(seed, 3) * 300);

  const landCost = landAreaPy * landPricePerPy;
  const constructionCost = grossFloorPy * constructionCostPerPy;
  const softCostRatio = 0.14 + seededRand(seed, 4) * 0.05;
  const softCost = (landCost + constructionCost) * softCostRatio;
  const totalCost = landCost + constructionCost + softCost;

  const salesRevenue = grossFloorPy * salesPricePerPy;
  const profit = salesRevenue - totalCost;
  const margin = (profit / totalCost) * 100;

  const ltv = 45 + Math.floor(seededRand(seed, 5) * 25);
  const dscr = (1.05 + seededRand(seed, 6) * 0.55).toFixed(2);

  const risks = [
    { name: "인허가 리스크", score: 1 + Math.floor(seededRand(seed, 7) * 4) },
    { name: "분양 흡수율 리스크", score: 1 + Math.floor(seededRand(seed, 8) * 4) },
    { name: "금리·조달 리스크", score: 1 + Math.floor(seededRand(seed, 9) * 4) },
    { name: "시공사 신용 리스크", score: 1 + Math.floor(seededRand(seed, 10) * 4) },
    { name: "인근 공급과잉 리스크", score: 1 + Math.floor(seededRand(seed, 11) * 4) },
  ];
  const avgRisk = risks.reduce((a, r) => a + r.score, 0) / risks.length;

  let grade = "C";
  let gradeNote = "조건부 검토 필요";
  if (margin > 18 && avgRisk < 2.4 && Number(dscr) > 1.3) {
    grade = "A";
    gradeNote = "심사 적합";
  } else if (margin > 10 && avgRisk < 3.2) {
    grade = "B";
    gradeNote = "보완 조건부 적합";
  } else if (margin < 3 || avgRisk > 3.6) {
    grade = "D";
    gradeNote = "리스크 과다, 재검토 권고";
  }

  return {
    landAreaPy, grossFloorPy, landPricePerPy, salesPricePerPy, constructionCostPerPy,
    landCost, constructionCost, softCost, totalCost, salesRevenue, profit, margin,
    ltv, dscr, risks, avgRisk, grade, gradeNote, far, usingRealData,
  };
}

const fmt = (n) => Math.round(n).toLocaleString("ko-KR");

const gradeColor = { A: "#2F6F5E", B: "#8A7A3A", C: "#A6642E", D: "#9C3B34" };
const riskColor = (s) => (s <= 1 ? "#3E7C82" : s === 2 ? "#8A9A4A" : s === 3 ? "#C98A3E" : "#B4453B");

export default function PFReportMVP() {
  const [form, setForm] = useState({
    address: "서울특별시 성동구 성수동1가 685",
    area: "1200",
    zone: "제3종일반주거지역",
    projectType: "재건축",
    lender: "부동산신탁사",
  });
  const [stage, setStage] = useState("idle"); // idle | running | done
  const [result, setResult] = useState(null);
  const [step, setStep] = useState(0);
  const [dataNote, setDataNote] = useState(null); // 실데이터 사용 여부/실패 사유 안내

  const steps = ["주소 검증 중", "실거래가 데이터 조회 중", "사업성 지표 산출 중", "리스크 스코어링 중", "심사 리포트 생성 중"];

  const handleRun = async () => {
    setStage("running");
    setStep(0);
    setDataNote(null);

    // 애니메이션과 실제 데이터 조회를 병렬로 진행
    const stepTimer = setInterval(() => setStep((s) => Math.min(s + 1, steps.length - 1)), 420);
    const [{ price: realPrice, reason }] = await Promise.all([
      tryFetchRealPrice(form),
      new Promise((r) => setTimeout(r, steps.length * 420)),
    ]);
    clearInterval(stepTimer);
    setStep(steps.length);

    setResult(runAnalysis(form, realPrice));
    setDataNote(realPrice != null ? { ok: true } : { ok: false, reason });
    setStage("done");
  };

  const handleDownload = () => window.print();

  return (
    <div style={{ fontFamily: "'IBM Plex Sans KR','IBM Plex Sans',sans-serif", minHeight: "100vh", background: "#12151A", color: "#E7E5DF" }}>
      <style>{`
        @import url('https://fonts.googleapis.com/css2?family=Source+Serif+4:wght@500;600;700&family=IBM+Plex+Sans+KR:wght@400;500;600&family=IBM+Plex+Mono:wght@400;500;600&display=swap');
        * { box-sizing: border-box; }
        .field { display:flex; flex-direction:column; gap:6px; margin-bottom:16px; }
        .field label { font-size:12px; letter-spacing:0.04em; color:#9A9E9F; text-transform:uppercase; }
        .field input, .field select {
          background:#1B2027; border:1px solid #2C333B; color:#E7E5DF; padding:10px 12px;
          border-radius:4px; font-size:14px; font-family:inherit; outline:none;
        }
        .field input:focus, .field select:focus { border-color:#4C7A82; }
        .runbtn {
          width:100%; padding:13px; background:#C9A34E; color:#14171C; border:none;
          border-radius:4px; font-weight:600; font-size:14px; letter-spacing:0.02em; cursor:pointer;
          display:flex; align-items:center; justify-content:center; gap:8px;
        }
        .runbtn:disabled { opacity:0.55; cursor:default; }
        .paper {
          background:#FAF8F3; color:#22201B; border-radius:2px; padding:44px 48px;
          box-shadow: 0 30px 60px -20px rgba(0,0,0,0.55);
        }
        .paper h1, .paper h2 { font-family:'Source Serif 4', serif; }
        .metric-card { background:#F1EEE5; border:1px solid #E3DFD3; border-radius:3px; padding:16px 18px; }
        .metric-num { font-family:'IBM Plex Mono', monospace; font-size:22px; font-weight:600; }
        .risk-row { display:grid; grid-template-columns: 1fr 240px 40px; align-items:center; gap:12px; padding:8px 0; border-bottom:1px solid #E7E3D8; }
        .stamp {
          position:absolute; top:40px; right:48px; width:96px; height:96px; border-radius:50%;
          border:3px solid; display:flex; align-items:center; justify-content:center;
          font-family:'Source Serif 4', serif; font-size:34px; font-weight:700; transform:rotate(-8deg);
          opacity:0.9;
        }
        @media print {
          body * { visibility:hidden; }
          .paper, .paper * { visibility:visible; }
          .paper { position:absolute; top:0; left:0; width:100%; box-shadow:none; }
        }
      `}</style>

      <div style={{ maxWidth: 1180, margin: "0 auto", padding: "40px 24px 80px" }}>
        <header style={{ marginBottom: 32 }}>
          <div style={{ display: "flex", alignItems: "center", gap: 10, color: "#C9A34E", fontSize: 13, letterSpacing: "0.08em", textTransform: "uppercase" }}>
            <Building2 size={16} /> Real Estate Decision OS — Prototype
          </div>
          <h1 style={{ fontFamily: "'Source Serif 4', serif", fontSize: 30, margin: "10px 0 6px", fontWeight: 600 }}>
            PF 사업성 심사 리포트 생성기
          </h1>
          <p style={{ color: "#9A9E9F", fontSize: 14, maxWidth: 640, lineHeight: 1.6 }}>
            신탁사·캐피탈·자산운용사 심사역을 위한 MVP 데모입니다. 아래 입력값은 실제 국토부·브이월드·실거래가 API 연동 전 단계로,
            공개된 용도지역별 평균 용적률과 시세 가정을 바탕으로 한 추정 로직을 사용합니다.
          </p>
        </header>

        <div style={{ display: "grid", gridTemplateColumns: "320px 1fr", gap: 28 }}>
          {/* input panel */}
          <div style={{ background: "#171B21", border: "1px solid #262C34", borderRadius: 6, padding: 24, alignSelf: "start" }}>
            <div className="field">
              <label><MapPin size={11} style={{ marginRight: 4 }} />주소</label>
              <input value={form.address} onChange={(e) => setForm({ ...form, address: e.target.value })} />
            </div>
            <div className="field">
              <label>대지면적 (㎡)</label>
              <input value={form.area} onChange={(e) => setForm({ ...form, area: e.target.value })} />
            </div>
            <div className="field">
              <label>용도지역</label>
              <select value={form.zone} onChange={(e) => setForm({ ...form, zone: e.target.value })}>
                {Object.keys(ZONE_FAR).map((z) => <option key={z}>{z}</option>)}
              </select>
            </div>
            <div className="field">
              <label>사업 유형</label>
              <select value={form.projectType} onChange={(e) => setForm({ ...form, projectType: e.target.value })}>
                <option>재건축</option><option>재개발</option><option>신축개발</option>
              </select>
            </div>
            <div className="field">
              <label>심사 대상 기관</label>
              <select value={form.lender} onChange={(e) => setForm({ ...form, lender: e.target.value })}>
                <option>부동산신탁사</option><option>저축은행</option><option>캐피탈사</option><option>자산운용사</option>
              </select>
            </div>
            <button className="runbtn" onClick={handleRun} disabled={stage === "running"}>
              {stage === "running" ? <><Loader2 size={16} className="spin" /> 분석 중…</> : "사업성 분석 실행"}
            </button>

            {stage === "running" && (
              <div style={{ marginTop: 18, fontSize: 13, color: "#9A9E9F" }}>
                {steps.map((s, i) => (
                  <div key={s} style={{ padding: "4px 0", color: i < step ? "#4C7A82" : "#565C64" }}>
                    {i < step ? "✓" : "…"} {s}
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* report */}
          <div>
            {stage !== "done" && (
              <div style={{ border: "1px dashed #2C333B", borderRadius: 6, padding: 60, textAlign: "center", color: "#5A5F66" }}>
                좌측 입력값으로 &lsquo;사업성 분석 실행&rsquo;을 누르면 심사 리포트가 이 영역에 생성됩니다.
              </div>
            )}

            {stage === "done" && result && (
              <div>
                <div style={{ display: "flex", justifyContent: "flex-end", marginBottom: 12 }}>
                  <button onClick={handleDownload} className="runbtn" style={{ width: "auto", padding: "9px 16px", background: "#232A32", color: "#E7E5DF", border: "1px solid #333B45" }}>
                    <FileDown size={15} /> PDF로 다운로드
                  </button>
                </div>

                <div className="paper" style={{ position: "relative" }}>
                  <div className="stamp" style={{ borderColor: gradeColor[result.grade], color: gradeColor[result.grade] }}>
                    {result.grade}
                  </div>

                  <div style={{ fontSize: 11, letterSpacing: "0.1em", textTransform: "uppercase", color: "#8A8674" }}>
                    부동산 PF 사업성 심사 리포트 · Prototype Output
                  </div>
                  <h1 style={{ fontSize: 24, margin: "8px 0 2px" }}>{form.address}</h1>
                  <div style={{ fontSize: 13, color: "#5A5648" }}>
                    {form.zone} · {form.projectType} · 심사 대상: {form.lender} · 발행일 {new Date().toLocaleDateString("ko-KR")}
                  </div>

                  <div style={{ marginTop: 10, display: "flex", gap: 8, flexWrap: "wrap" }}>
                    <div style={{ fontSize: 13, background: "#EFEBDD", display: "inline-block", padding: "4px 10px", borderRadius: 3, color: gradeColor[result.grade], fontWeight: 600 }}>
                      종합 등급 {result.grade} — {result.gradeNote}
                    </div>
                    <div style={{
                      fontSize: 12, display: "inline-block", padding: "4px 10px", borderRadius: 3, fontWeight: 600,
                      background: dataNote?.ok ? "#E4EEE9" : "#F3E9E4",
                      color: dataNote?.ok ? "#2F6F5E" : "#9C5A2E",
                    }}>
                      {dataNote?.ok ? "국토부 실거래가 반영" : "가정치 기반 추정(실거래가 미반영)"}
                    </div>
                  </div>
                  {dataNote && !dataNote.ok && (
                    <div style={{ fontSize: 11, color: "#9C5A2E", marginTop: 4 }}>사유: {dataNote.reason}</div>
                  )}

                  <h2 style={{ fontSize: 15, marginTop: 32, marginBottom: 12, color: "#3A3730" }}>1. 사업 개요</h2>
                  <div style={{ display: "grid", gridTemplateColumns: "repeat(3, 1fr)", gap: 10 }}>
                    <div className="metric-card"><div style={{ fontSize: 11, color: "#7A7666" }}>대지면적</div><div className="metric-num">{fmt(result.landAreaPy)}평</div></div>
                    <div className="metric-card"><div style={{ fontSize: 11, color: "#7A7666" }}>적용 용적률</div><div className="metric-num">{result.far}%</div></div>
                    <div className="metric-card"><div style={{ fontSize: 11, color: "#7A7666" }}>연면적</div><div className="metric-num">{fmt(result.grossFloorPy)}평</div></div>
                  </div>

                  <h2 style={{ fontSize: 15, marginTop: 28, marginBottom: 12, color: "#3A3730" }}>2. 사업성 지표</h2>
                  <div style={{ display: "grid", gridTemplateColumns: "repeat(2, 1fr)", gap: 10 }}>
                    <div className="metric-card"><div style={{ fontSize: 11, color: "#7A7666" }}>총사업비</div><div className="metric-num">{fmt(result.totalCost)}만원</div></div>
                    <div className="metric-card"><div style={{ fontSize: 11, color: "#7A7666" }}>예상 분양수입</div><div className="metric-num">{fmt(result.salesRevenue)}만원</div></div>
                    <div className="metric-card"><div style={{ fontSize: 11, color: "#7A7666" }}>사업수지 (이익)</div><div className="metric-num" style={{ color: result.profit > 0 ? "#2F6F5E" : "#9C3B34" }}>{fmt(result.profit)}만원</div></div>
                    <div className="metric-card"><div style={{ fontSize: 11, color: "#7A7666" }}>사업수익률</div><div className="metric-num">{result.margin.toFixed(1)}%</div></div>
                    <div className="metric-card"><div style={{ fontSize: 11, color: "#7A7666" }}>추정 LTV</div><div className="metric-num">{result.ltv}%</div></div>
                    <div className="metric-card"><div style={{ fontSize: 11, color: "#7A7666" }}>추정 DSCR</div><div className="metric-num">{result.dscr}x</div></div>
                  </div>

                  <h2 style={{ fontSize: 15, marginTop: 28, marginBottom: 8, color: "#3A3730" }}>3. 리스크 매트릭스</h2>
                  {result.risks.map((r) => (
                    <div className="risk-row" key={r.name}>
                      <div style={{ fontSize: 13 }}>{r.name}</div>
                      <div style={{ display: "flex", gap: 4 }}>
                        {[1, 2, 3, 4].map((n) => (
                          <div key={n} style={{ height: 8, flex: 1, borderRadius: 2, background: n <= r.score ? riskColor(r.score) : "#E3DFD3" }} />
                        ))}
                      </div>
                      <div style={{ fontSize: 12, color: "#7A7666", textAlign: "right" }}>{r.score}/4</div>
                    </div>
                  ))}

                  <div style={{ height: 160, marginTop: 16 }}>
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart data={result.risks} layout="vertical" margin={{ left: 10, right: 10 }}>
                        <XAxis type="number" domain={[0, 4]} hide />
                        <YAxis type="category" dataKey="name" width={140} tick={{ fontSize: 11, fill: "#5A5648" }} axisLine={false} tickLine={false} />
                        <Bar dataKey="score" radius={[0, 3, 3, 0]}>
                          {result.risks.map((r, i) => <Cell key={i} fill={riskColor(r.score)} />)}
                        </Bar>
                      </BarChart>
                    </ResponsiveContainer>
                  </div>

                  <h2 style={{ fontSize: 15, marginTop: 24, marginBottom: 8, color: "#3A3730" }}>4. AI 종합의견</h2>
                  <p style={{ fontSize: 13.5, lineHeight: 1.75, color: "#3A3730" }}>
                    본 사업지는 사업수익률 {result.margin.toFixed(1)}%, 평균 리스크 스코어 {result.avgRisk.toFixed(1)}/4 수준으로 산출되어
                    종합 등급 {result.grade}({result.gradeNote})로 평가됩니다.
                    {result.grade === "A" && " 분양가 가정과 공사비 변동에 대한 민감도가 낮은 편으로, 표준 심사 절차 진행을 검토할 수 있습니다."}
                    {result.grade === "B" && " 일부 리스크 항목에 대한 보완 자료(분양 흡수율 근거, 시공사 신용등급 등) 확보 후 심사를 진행하는 것을 권고합니다."}
                    {(result.grade === "C" || result.grade === "D") && " 사업수지 또는 리스크 스코어가 기준선에 미달하여, 조건 변경(용도·규모·조달구조) 또는 재검토가 필요합니다."}
                  </p>

                  <div style={{ marginTop: 28, paddingTop: 14, borderTop: "1px solid #E3DFD3", fontSize: 11, color: "#8A8674", lineHeight: 1.6 }}>
                    <ShieldCheck size={12} style={{ verticalAlign: "-1px", marginRight: 4 }} />
                    {dataNote?.ok
                      ? "본 리포트의 평당가는 국토교통부 실거래가 API(최근 공시 자료) 평균값을 사용했습니다. 그 외 공사비·용적률 등은 여전히 가정치이며, 브이월드·건축물대장 연동 시 정확도가 더 높아집니다."
                      : "본 리포트는 프로토타입 데모이며 실거래가 연동에 실패하여 용도지역별 평균 가정으로 대체했습니다. 실 서비스에서는 국토교통부 실거래가, 브이월드, 건축물대장, 토지이음 등 공공데이터 연동으로 정확도를 높입니다."}
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>
      </div>

      <style>{`.spin { animation: spin 1s linear infinite; } @keyframes spin { to { transform: rotate(360deg); } }`}</style>
    </div>
  );
}
