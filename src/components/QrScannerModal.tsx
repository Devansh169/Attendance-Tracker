import React, { useEffect, useRef, useState } from 'react';
import { Html5Qrcode } from 'html5-qrcode';
import { Camera, X } from 'lucide-react';

interface QrScannerModalProps {
  onScanSuccess: (decodedText: string) => void;
  onClose: () => void;
}

export function QrScannerModal({ onScanSuccess, onClose }: QrScannerModalProps) {
  const containerId = 'rollcall-qr-reader';
  const scannerRef = useRef<Html5Qrcode | null>(null);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [starting, setStarting] = useState(true);

  useEffect(() => {
    let active = true;
    const scanner = new Html5Qrcode(containerId);
    scannerRef.current = scanner;

    scanner
      .start(
        { facingMode: 'environment' },
        { fps: 10, qrbox: { width: 240, height: 240 } },
        (decodedText) => {
          if (!active) return;
          active = false;
          scanner
            .stop()
            .catch(() => {})
            .finally(() => {
              onScanSuccess(decodedText);
            });
        },
        () => {
          // Ignore per-frame non-match scan ticks
        }
      )
      .then(() => {
        if (active) setStarting(false);
      })
      .catch((err) => {
        if (!active) return;
        setStarting(false);
        const msg =
          err instanceof Error
            ? err.message
            : 'Camera access was denied or no camera was detected.';
        setCameraError(msg);
      });

    return () => {
      active = false;
      if (scannerRef.current) {
        scannerRef.current
          .stop()
          .catch(() => {})
          .finally(() => {
            try {
              scannerRef.current?.clear();
            } catch {
              // Ignore cleanup errors if element unmounted
            }
          });
      }
    };
  }, [onScanSuccess]);

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/70 p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Scan Classroom QR Code"
    >
      <div className="w-full max-w-md bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="flex items-center justify-between px-5 py-4 border-b border-slate-200">
          <div className="flex items-center gap-2">
            <Camera className="w-4 h-4 text-slate-700" />
            <h3 className="font-display text-sm font-semibold text-slate-900">
              Scan Classroom QR Code
            </h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close scanner"
            className="p-1.5 text-slate-500 hover:text-slate-900 rounded-md hover:bg-slate-100 transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5">
          {cameraError ? (
            <div className="p-4 rounded-lg border border-amber-200 bg-amber-50 text-xs text-amber-900 space-y-2">
              <p className="font-semibold">Camera unavailable</p>
              <p className="leading-relaxed">{cameraError}</p>
              <p className="text-slate-700">
                Close this dialog and paste the attendance link copied from the teacher&apos;s
                screen, or enter the Session ID and token directly.
              </p>
            </div>
          ) : (
            <div className="space-y-3">
              <div
                id={containerId}
                className="w-full min-h-[280px] rounded-lg overflow-hidden bg-slate-950"
              />
              <p className="text-xs text-slate-600 text-center">
                {starting
                  ? 'Requesting camera permission...'
                  : 'Point your camera at the dynamic QR displayed on the classroom projector.'}
              </p>
            </div>
          )}

          <div className="mt-4 flex justify-end">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors whitespace-nowrap"
            >
              Close
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
