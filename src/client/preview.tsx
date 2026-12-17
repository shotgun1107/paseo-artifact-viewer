import { useEffect, useRef, useState } from "react";
import type { ArtifactKind } from "../shared/artifacts";
import { createPreviewSession, type PreviewStatus } from "./preview-session";
import { ui, useUiLocale } from "./ui-locale";

/** HTML/SVG documents load external https resources directly; the frame policy keeps connections, workers and nested frames blocked. */
export function Preview({ kind, code, running, restart, onError, onStatus }: { kind: ArtifactKind; code: string; running: boolean; restart: number; onError: (error: string | null) => void; onStatus?: (status: PreviewStatus) => void }) {
  useUiLocale();
  const frame = useRef<HTMLIFrameElement>(null), session = useRef<ReturnType<typeof createPreviewSession> | null>(null);
  const latest = useRef(code), callback = useRef(onError), lastSent = useRef<string | null>(null);
  latest.current = code; callback.current = onError;
  const report = useRef(onStatus); report.current = onStatus;
  const [status, setStatus] = useState<PreviewStatus>({ state: "loading" });
  useEffect(() => {
    if (!running || !frame.current) return;
    const current = createPreviewSession(frame.current, kind, latest.current, next => { setStatus(next); callback.current(next.state === "error" ? next.message ?? ui("Runtime error", "실행 오류") : null); report.current?.(next); });
    session.current = current; lastSent.current = latest.current;
    return () => { session.current = null; current.dispose(); };
  }, [kind, running, restart]);
  useEffect(() => {
    if (!running || code === lastSent.current) return;
    const timer = setTimeout(() => { session.current?.update(code); lastSent.current = code; }, 300);
    return () => clearTimeout(timer);
  }, [code, running]);
  if (!running) return <div style={{ padding: 28, lineHeight: 1.7, textAlign: "center", color: "var(--av-muted,#777)" }}>
    <p>{ui("The preview is paused.", "미리보기가 일시 중지되었습니다.")}</p>
  </div>;
  return <div style={{ position: "relative", height: "100%", minHeight: 160, display: "flex", flexDirection: "column" }}>
    <div style={{ position: "relative", flex: 1, minHeight: 160 }}>
      <iframe ref={frame} title={ui("Artifact preview frame", "아티팩트 실행 화면")} sandbox={kind === "html" ? "allow-scripts" : "allow-scripts allow-same-origin"} referrerPolicy="no-referrer" style={{ display: "block", border: 0, width: "100%", height: "100%", minHeight: 160, background: "white" }} />
      {status.state === "loading" && <div role="status" style={{ position: "absolute", inset: 0, display: "flex", alignItems: "center", justifyContent: "center", flexDirection: "column", gap: 12, background: "var(--av-surface,#fff)", color: "var(--av-muted,#777)", fontSize: 13 }}><span style={{ width: 22, height: 22, border: "2px solid currentColor", borderRightColor: "transparent", borderRadius: "50%", animation: "av-spin .9s linear infinite" }} /><span>{ui("Preparing preview…", "미리보기 준비 중…")}</span></div>}
    </div>
  </div>;
}
