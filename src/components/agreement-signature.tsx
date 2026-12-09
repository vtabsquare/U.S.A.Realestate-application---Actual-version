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
}: AgreementSignatureProps) {
  const [mode, setMode] = useState<"draw" | "upload">("draw");
  const [isDrawing, setIsDrawing] = useState(false);
  const [hasDrawnStroke, setHasDrawnStroke] = useState(() => value.startsWith("data:"));
  const [uploadedPreview, setUploadedPreview] = useState<string>(() =>
    value.startsWith("data:") ? value : "",
  );
  const [uploadError, setUploadError] = useState<string>("");
  const hasDrawnRef = useRef(value.startsWith("data:"));
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!value) {
      setHasDrawnStroke(false);
      setUploadedPreview("");
      setUploadError("");
      hasDrawnRef.current = false;
      const canvas = canvasRef.current;
      if (canvas) {
        const ctx = canvas.getContext("2d");
        ctx?.clearRect(0, 0, canvas.width, canvas.height);
      }
      if (fileInputRef.current) {
        fileInputRef.current.value = "";
      }
    }
  }, [value]);

  function switchMode(nextMode: "draw" | "upload") {
    if (nextMode === mode) return;
    setMode(nextMode);
    setUploadError("");
    if (nextMode === "draw") {
      const canvas = canvasRef.current;
      if (hasDrawnRef.current && canvas) {
        onChange(canvas.toDataURL("image/png"));
      } else {
        onChange("");
      }
    } else {
      onChange(uploadedPreview || "");
    }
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

  function handleFileUpload(event: React.ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    if (!file) return;
    setUploadError("");

    if (!["image/png", "image/jpeg"].includes(file.type)) {
      setUploadError("Please attach a PNG or JPEG signature image.");
      return;
    }

    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        // Render onto a clean white-background canvas (520x120) so transparent PNGs
        // or off-white scans are standardized on a clear white background.
        const offscreen = document.createElement("canvas");
        offscreen.width = 520;
        offscreen.height = 120;
        const ctx = offscreen.getContext("2d");
        if (!ctx) return;

        ctx.fillStyle = "#ffffff";
        ctx.fillRect(0, 0, offscreen.width, offscreen.height);

        const pad = 12;
        const maxW = offscreen.width - pad * 2;
        const maxH = offscreen.height - pad * 2;
        const scale = Math.min(maxW / img.width, maxH / img.height, 1);
        const drawW = img.width * scale;
        const drawH = img.height * scale;
        const dx = (offscreen.width - drawW) / 2;
        const dy = (offscreen.height - drawH) / 2;
        ctx.drawImage(img, dx, dy, drawW, drawH);

        const dataUrl = offscreen.toDataURL("image/png");
        setUploadedPreview(dataUrl);
        onChange(dataUrl);
      };
      img.onerror = () => {
        setUploadError("Could not read that image. Try another PNG or JPEG file.");
      };
      img.src = String(reader.result);
    };
    reader.readAsDataURL(file);
  }

  function clearSignature() {
    if (mode === "upload") {
      setUploadedPreview("");
      setUploadError("");
      if (fileInputRef.current) fileInputRef.current.value = "";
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
            role="tab"
            aria-selected={mode === "upload"}
            className={`agreement-sig-tab rounded-lg border px-2.5 py-1 text-xs font-semibold transition-colors ${
              mode === "upload"
                ? "is-active border-primary bg-primary/10 text-primary"
                : "border-slate-200 bg-white text-slate-600 hover:text-slate-900"
            }`}
            onClick={() => switchMode("upload")}
          >
            Upload PNG/JPEG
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

      {mode === "draw" ? (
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
      ) : (
        <div className="grid gap-2">
          <input
            id={id}
            ref={fileInputRef}
            type="file"
            accept="image/png,image/jpeg"
            onChange={handleFileUpload}
            className="sr-only"
          />
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="flex min-h-[76px] w-full flex-col items-center justify-center gap-1 rounded-xl border border-dashed border-violet-300 bg-white px-3 py-3 text-xs text-slate-600 hover:bg-violet-50/40"
          >
            <span className="font-semibold text-primary">
              {uploadedPreview ? "Replace signature image" : "Attach PNG or JPEG signature"}
            </span>
            <span className="text-[11px] text-slate-400">
              Use a clear white background (PNG or JPEG)
            </span>
          </button>
          {uploadError && (
            <p className="text-xs font-medium text-destructive" role="alert">
              {uploadError}
            </p>
          )}
          {uploadedPreview && (
            <div className="flex items-center justify-between gap-3 rounded-lg border border-dashed border-violet-300 bg-white px-3 py-2">
              <img
                src={uploadedPreview}
                alt="Uploaded signature preview"
                className="h-12 max-w-[220px] object-contain"
              />
              <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-[11px] font-semibold text-emerald-700">
                Signed electronically
              </span>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
