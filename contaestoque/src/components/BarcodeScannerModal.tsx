import React, { useEffect, useRef, useState } from 'react';
import { BrowserMultiFormatReader, type IScannerControls } from '@zxing/browser';
import { Camera, Flashlight, RefreshCw, X, AlertCircle, ScanLine } from 'lucide-react';
import type { CatalogAddress, CatalogLot, CatalogProduct } from '../types/inventory';

interface BarcodeScannerModalProps {
  open: boolean;
  targetLabel?: string;
  products: CatalogProduct[];
  addresses: CatalogAddress[];
  lots: CatalogLot[];
  onScan: (code: string) => void;
  onClose: () => void;
}

function playBeep() {
  try {
    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(1040, ctx.currentTime);
    gain.gain.setValueAtTime(0.12, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.09);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + 0.09);
  } catch {
    // Ignore audio blocked errors
  }
}

export const BarcodeScannerModal: React.FC<BarcodeScannerModalProps> = ({
  open,
  targetLabel = 'Código de Barras / Endereço / Lote',
  products,
  addresses,
  lots,
  onScan,
  onClose,
}) => {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const controlsRef = useRef<IScannerControls | null>(null);
  const lastScannedRef = useRef<string>('');

  const [devices, setDevices] = useState<MediaDeviceInfo[]>([]);
  const [selectedDeviceId, setSelectedDeviceId] = useState<string>('');
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [torchOn, setTorchOn] = useState(false);
  const [torchSupported, setTorchSupported] = useState(false);

  useEffect(() => {
    if (!open) return;

    let cancelled = false;
    lastScannedRef.current = '';
    setCameraError(null);
    setTorchOn(false);

    const startScanner = async () => {
      if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
        setCameraError(
          'Seu navegador não suporta acesso direto à câmera neste contexto. Use a simulação rápida abaixo ou digite no campo de catálogo.'
        );
        return;
      }

      try {
        const videoDevices = await BrowserMultiFormatReader.listVideoInputDevices();
        if (cancelled) return;
        setDevices(videoDevices);

        const rearCam = videoDevices.find((d) =>
          /back|rear|environment|traseira/i.test(d.label)
        );
        const chosenId = selectedDeviceId || rearCam?.deviceId || videoDevices[0]?.deviceId;
        if (chosenId && chosenId !== selectedDeviceId) {
          setSelectedDeviceId(chosenId);
        }

        if (!videoRef.current) return;
        const reader = new BrowserMultiFormatReader();

        const controls = await reader.decodeFromVideoDevice(
          chosenId || undefined,
          videoRef.current,
          (result) => {
            if (result && !cancelled) {
              const text = result.getText().trim();
              if (text && text !== lastScannedRef.current) {
                lastScannedRef.current = text;
                playBeep();
                if (navigator.vibrate) navigator.vibrate(60);
                onScan(text);
              }
            }
          }
        );

        if (cancelled) {
          controls.stop();
          return;
        }
        controlsRef.current = controls;

        // Check torch capability
        const stream = videoRef.current?.srcObject as MediaStream | null;
        const track = stream?.getVideoTracks?.()[0];
        const caps = track?.getCapabilities?.() as { torch?: boolean } | undefined;
        setTorchSupported(Boolean(caps?.torch));
      } catch (err) {
        if (!cancelled) {
          const msg =
            err instanceof Error && err.name === 'NotAllowedError'
              ? 'Permissão de câmera negada. Autorize a câmera nas configurações do navegador ou utilize os códigos de teste abaixo.'
              : 'Não foi possível iniciar a câmera neste dispositivo. Utilize os códigos de teste abaixo ou a busca por catálogo.';
          setCameraError(msg);
        }
      }
    };

    startScanner();

    return () => {
      cancelled = true;
      controlsRef.current?.stop();
      controlsRef.current = null;
    };
  }, [open, selectedDeviceId, onScan]);

  const toggleTorch = async () => {
    try {
      const stream = videoRef.current?.srcObject as MediaStream | null;
      const track = stream?.getVideoTracks?.()[0];
      if (!track) return;
      const next = !torchOn;
      await track.applyConstraints({
        advanced: [{ torch: next } as MediaTrackConstraintSet],
      });
      setTorchOn(next);
    } catch {
      setTorchSupported(false);
    }
  };

  if (!open) return null;

  const sampleProductBarcodes = products.slice(0, 2);
  const sampleAddress = addresses[0];
  const sampleLot = lots[0];

  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-950/75 backdrop-blur-sm sm:p-4">
      <div className="w-full sm:max-w-lg rounded-t-3xl sm:rounded-2xl bg-white border border-slate-200 overflow-hidden shadow-2xl">
        <div className="flex items-center justify-between px-5 py-4 border-b border-slate-200">
          <div className="min-w-0">
            <h3 className="text-base font-semibold text-slate-900 font-display truncate">
              Leitor de Código de Barras
            </h3>
            <p className="text-xs text-slate-500 truncate mt-0.5">
              Aponte a câmera para: {targetLabel}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Fechar leitor"
            className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-xl text-slate-500 hover:bg-slate-100"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-5 space-y-4">
          <div className="relative aspect-[4/3] w-full rounded-xl overflow-hidden bg-slate-900 flex items-center justify-center">
            <video
              ref={videoRef}
              className="w-full h-full object-cover"
              muted
              playsInline
            />

            {!cameraError && (
              <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
                <div className="w-4/5 h-28 border-2 border-white/80 rounded-xl relative shadow-[0_0_0_9999px_rgba(15,23,42,0.45)]">
                  <div className="absolute inset-x-3 top-1/2 h-0.5 bg-blue-400/90" />
                </div>
              </div>
            )}

            {cameraError && (
              <div className="absolute inset-0 bg-slate-900 p-6 flex flex-col items-center justify-center text-center space-y-3">
                <Camera className="w-9 h-9 text-slate-400" />
                <p className="text-xs text-slate-300 leading-relaxed max-w-xs">
                  {cameraError}
                </p>
              </div>
            )}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2">
            {devices.length > 1 ? (
              <select
                value={selectedDeviceId}
                onChange={(e) => setSelectedDeviceId(e.target.value)}
                aria-label="Selecionar câmera"
                className="flex-1 min-h-[44px] rounded-xl border border-slate-300 bg-white px-3 text-xs text-slate-700"
              >
                {devices.map((d, idx) => (
                  <option key={d.deviceId} value={d.deviceId}>
                    {d.label || `Câmera ${idx + 1}`}
                  </option>
                ))}
              </select>
            ) : (
              <span className="text-xs text-slate-500 inline-flex items-center gap-1.5">
                <ScanLine className="w-4 h-4 text-blue-700" />
                EAN-13, Code-128, Code-39 e QR Code
              </span>
            )}

            <div className="flex items-center gap-2">
              {torchSupported && (
                <button
                  type="button"
                  onClick={toggleTorch}
                  className={`inline-flex items-center gap-1.5 px-3 min-h-[44px] rounded-xl border text-xs font-medium transition-colors ${
                    torchOn
                      ? 'bg-amber-50 border-amber-300 text-amber-800'
                      : 'bg-white border-slate-300 text-slate-700 hover:bg-slate-50'
                  }`}
                >
                  <Flashlight className="w-4 h-4" />
                  Lanterna
                </button>
              )}
              <button
                type="button"
                onClick={() => {
                  lastScannedRef.current = '';
                  setSelectedDeviceId((prev) => prev);
                }}
                className="inline-flex items-center gap-1.5 px-3 min-h-[44px] rounded-xl border border-slate-300 bg-white text-xs font-medium text-slate-700 hover:bg-slate-50"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                Reiniciar
              </button>
            </div>
          </div>

          <div className="pt-2 border-t border-slate-200 space-y-2">
            <div className="flex items-center gap-1.5 text-xs font-medium text-slate-600">
              <AlertCircle className="w-3.5 h-3.5 text-slate-400" />
              <span>
                {sampleProductBarcodes.length > 0 || sampleAddress || sampleLot
                  ? 'Simular leitura rápida do catálogo:'
                  : 'Testar código simulado sem câmera:'}
              </span>
            </div>
            {(sampleProductBarcodes.length > 0 || sampleAddress || sampleLot) ? (
              <div className="grid grid-cols-2 gap-2">
                {sampleProductBarcodes.map((p) => (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => {
                      playBeep();
                      onScan(p.barcode);
                    }}
                    className="text-left px-3 py-2 min-h-[44px] rounded-lg border border-slate-200 bg-slate-50 hover:bg-blue-50 hover:border-blue-300 transition-colors"
                  >
                    <div className="font-mono text-xs font-semibold text-blue-700 tabular-nums">
                      {p.barcode}
                    </div>
                    <div className="text-[11px] text-slate-600 truncate">
                      {p.sku} · {p.description}
                    </div>
                  </button>
                ))}
                {sampleAddress && (
                  <button
                    type="button"
                    onClick={() => {
                      playBeep();
                      onScan(sampleAddress.code);
                    }}
                    className="text-left px-3 py-2 min-h-[44px] rounded-lg border border-slate-200 bg-slate-50 hover:bg-blue-50 hover:border-blue-300 transition-colors"
                  >
                    <div className="font-mono text-xs font-semibold text-slate-800">
                      {sampleAddress.code}
                    </div>
                    <div className="text-[11px] text-slate-600 truncate">
                      Endereço · {sampleAddress.zone}
                    </div>
                  </button>
                )}
              </div>
            ) : (
              <p className="text-xs text-slate-500">
                Catálogo vazio no momento. Ao ler um código pela câmera, ele será preenchido para confirmação mesmo fora do catálogo.
              </p>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
