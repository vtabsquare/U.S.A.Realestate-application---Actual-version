import { useEffect, useRef, useState } from "react";

interface AgreementSignatureProps {
  id: string;
  label: string;
  value: string;
  onChange: (value: string) => void;
  signerHint?: string | undefined;
}

export function AgreementSignature({
  id,
  label,
  value,
  onChange,
  signerHint,
}: AgreementSignatureProps) {
  const [mode, setMode] = useState<"type" | "draw">("type");
  const [typedName, setTypedName] = useState(() => (value.startsWith("data:") ? "" : value));
  const [isDrawing, setIsDrawing] = useState(false);
  const [hasDrawnStroke, setHasDrawnStroke] = useState(() => value.startsWith("data:"));
  const hasDrawnRef = useRef(value.startsWith("data:"));
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    if (!value) {
      setTypedName("");
      setHasDrawnStroke(false);
      hasDrawnRef.current = false;
      const canvas = canvasRef.current;
      if (canvas) {
        const ctx = canvas.getContext("2d");
        ctx?.clearRect(0, 0, canvas.width, canvas.height);
      }
    }
  }, [value]);

  function switchMode(nextMode: "type" | "draw") {
    if (nextMode === mode) return;
    setMode(nextMode);
    if (nextMode === "type") {
      onChange(typedName.trim());
    } else {
      const canvas = canvasRef.current;
      if (hasDrawnRef.current && canvas) {
        onChange(canvas.toDataURL("image/png"));
      } else {
        onChange("");
      }
    }
  }

  function handleTypedChange(next: string) {
    setTypedName(next);
    onChange(next.trim());
  }

  function getPoint(event: React.PointerEvent<HTMLCanvasElement>) {
    const canvas = canvasRef.current;
    if (!canvas) return { x: 0, y: 0 };
    const rect = canvas.getBoundingClientRect();
    const scaleX = canvas.width / (rect.width || 1);
    const scaleY = canvas.height / (rect.height || 1);
    return {
      x: (event.clientX - rect.left) * scaleX,
      y: (event.clientY - rect.top) * scaleY,
    };
  }

  function handlePointerDown(event: React.PointerEvent<HTMLCanvasElement>) {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    canvas.setPointerCapture(event.pointerId);
    const { x, y } = getPoint(event);
    ctx.strokeStyle = "#1a0b3b";
    ctx.lineWidth = 2.4;
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    ctx.beginPath();
    ctx.moveTo(x, y);
    setIsDrawing(true);
  }

  function handlePointerMove(event: React.PointerEvent<HTMLCanvasElement>) {
    if (!isDrawing) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const { x, y } = getPoint(event);
    ctx.lineTo(x, y);
    ctx.stroke();
    if (!hasDrawnRef.current) {
      hasDrawnRef.current = true;
      setHasDrawnStroke(true);
    }
  }

  function finishStroke(event: React.PointerEvent<HTMLCanvasElement>) {
    if (!isDrawing) return;
    setIsDrawing(false);
    const canvas = canvasRef.current;
    if (!canvas) return;
    if (canvas.hasPointerCapture(event.pointerId)) {
      canvas.releasePointerCapture(event.pointerId);
    }
    if (hasDrawnRef.current) {
      onChange(canvas.toDataURL("image/png"));
    }
  }

  function clearSignature() {
    if (mode === "type") {
      setTypedName("");
      onChange("");
      return;
    }
    const canvas = canvasRef.current;
    if (canvas) {
      const ctx = canvas.getContext("2d");
      ctx?.clearRect(0, 0, canvas.width, canvas.height);
    }
    hasDrawnRef.current = false;
    setHasDrawnStroke(false);
    onChange("");
  }

  const trimmedHint = signerHint?.trim();

  return (
    <div
      className="agreement-signature-box grid gap-2 rounded-xl border border-slate-200/80 bg-white/80 p-3"
      role="group"
      aria-labelledby={`${id}-label`}
    >
      <div className="agreement-signature-header flex flex-wrap items-center justify-between gap-2">
        <label
          className="agreement-signature-label text-xs font-semibold text-foreground"
          htmlFor={id}
          id={`${id}-label`}
        >
          {label}
        </label>
        <div
          className="agreement-signature-tabs inline-flex items-center gap-1.5"
          role="tablist"
          aria-label="Signature input mode"
        >
          <button
            type="button"
            role="tab"
            aria-selected={mode === "type"}
            className={`agreement-sig-tab rounded-lg border px-2.5 py-1 text-xs font-semibold transition-colors ${
              mode === "type"
                ? "is-active border-primary bg-primary/10 text-primary"
                : "border-slate-200 bg-white text-slate-600 hover:text-slate-900"
            }`}
            onClick={() => switchMode("type")}
          >
            Type
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={mode === "draw"}
            className={`agreement-sig-tab rounded-lg border px-2.5 py-1 text-xs font-semibold transition-colors ${
              mode === "draw"
                ? "is-active border-primary bg-primary/10 text-primary"
                : "border-slate-200 bg-white text-slate-600 hover:text-slate-900"
            }`}
            onClick={() => switchMode("draw")}
          >
            Draw
          </button>
          <button
            type="button"
            className="agreement-sig-clear rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs font-semibold text-slate-600 hover:border-slate-300 hover:text-slate-900"
            onClick={clearSignature}
          >
            Clear
          </button>
        </div>
      </div>

      {mode === "type" ? (
        <div className="agreement-signature-typed-wrap grid gap-2">
          <input
            id={id}
            name={id}
            type="text"
            className="form-input"
            value={typedName}
            onChange={(event) => handleTypedChange(event.target.value)}
            placeholder={
              trimmedHint ? `Type "${trimmedHint}" to sign` : "Type your full legal name to sign"
            }
            maxLength={100}
            autoComplete="off"
          />
          {typedName.trim().length > 0 && (
            <div
              className="agreement-signature-preview flex items-center justify-between gap-3 rounded-lg border border-dashed border-violet-300 bg-violet-50/70 px-3 py-2"
              aria-live="polite"
            >
              <span className="agreement-signature-script font-serif text-base italic font-semibold text-[#1a0b3b]">
                {typedName.trim()}
              </span>
              <span className="agreement-signature-badge rounded-full bg-emerald-100 px-2 py-0.5 text-[11px] font-semibold text-emerald-700">
                Signed electronically
              </span>
            </div>
          )}
        </div>
      ) : (
        <div className="agreement-signature-canvas-wrap relative overflow-hidden rounded-xl border border-dashed border-violet-300 bg-white">
          <canvas
            id={id}
            ref={canvasRef}
            width={520}
            height={120}
            className="agreement-signature-canvas block h-28 w-full cursor-crosshair touch-none"
            aria-label={`${label} drawing pad`}
            onPointerDown={handlePointerDown}
            onPointerMove={handlePointerMove}
            onPointerUp={finishStroke}
            onPointerCancel={finishStroke}
          />
          {!hasDrawnStroke && (
            <span className="agreement-signature-placeholder pointer-events-none absolute inset-0 grid place-items-center text-xs text-slate-400">
              Draw your signature here with mouse or finger
            </span>
          )}
        </div>
      )}
    </div>
  );
}
