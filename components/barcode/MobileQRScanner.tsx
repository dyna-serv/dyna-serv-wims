"use client";


import { SearchableSelect } from "@/components/ui/SearchableSelect";
// specs/18-barcode-integration FR-1, FR-2, FR-2.3, AC-1, AC-2, AC-4
// Floor surface component — direct rear-camera stream with graceful fallback to any available camera.

import { useEffect, useId, useRef, useState } from "react";
import {
  Html5Qrcode,
  Html5QrcodeSupportedFormats,
} from "html5-qrcode";
import { RefreshCw, AlertCircle, Camera, Check } from "@/components/ui/icons";
import { useScannerSettings } from "./ScannerSettingsProvider";
import { Skeleton } from "@/components/ui/Skeleton";

// R11 scoped exception: WAN:<uuid> is the only valid Code 128 payload.
const WAN_UUID_PATTERN =
  /^WAN:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

interface MobileQRScannerProps {
  onScan: (payload: string) => void;
  /** Default false — Code 128 only accepted on the R11 advance-notice route. */
  allowCode128?: boolean;
  /** When true the scanner is active but decode callbacks are suppressed. */
  paused?: boolean;
}

interface CameraDevice {
  id: string;
  label: string;
}

interface ScannerInstance {
  start?: (
    cameraConfig: string | object,
    config: object,
    onSuccess: (decodedText: string) => void,
    onError: (error: string) => void,
  ) => Promise<void>;
  render?: (
    onSuccess: (decodedText: string) => void,
    onError: (error: string) => void,
  ) => void;
  pause: () => void;
  stop?: () => Promise<void>;
  clear: () => Promise<void>;
  getRunningTrackCameraCapabilities?: () => {
    torchFeature?: () => { isSupported: () => boolean };
  };
  applyVideoConstraints?: (constraints: MediaTrackConstraints) => Promise<void>;
  isScanning?: boolean;
}

function createScanner(id: string, config: object): ScannerInstance | null {
  try {
    return new (
      Html5Qrcode as unknown as new (
        id: string,
        config: object,
      ) => ScannerInstance
    )(id, config);
  } catch (e) {
    if (e instanceof TypeError && /not a constructor/i.test(String(e))) {
      return (
        Html5Qrcode as unknown as (
          id: string,
          config: object,
        ) => ScannerInstance
      )(id, config);
    }
  }
  return null;
}

export function MobileQRScanner({
  onScan,
  allowCode128 = false,
  paused = false,
}: MobileQRScannerProps) {
  const instanceId = useId().replace(/[^a-zA-Z0-9_-]/g, "");
  const elementId = `html5qr-code-${instanceId}`;
  const cameraSelectId = `${elementId}-camera-select`;

  const pausedRef = useRef(paused);
  const onScanRef = useRef(onScan);
  const allowCode128Ref = useRef(allowCode128);
  const scannerSettings = useScannerSettings();

  const [isLoading, setIsLoading] = useState(true);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [cameras, setCameras] = useState<CameraDevice[]>([]);
  const [selectedCameraId, setSelectedCameraId] = useState<string | null>(null);
  const [retryCount, setRetryCount] = useState(0);

  // Keep refs in sync with props on every render.
  pausedRef.current = paused;
  onScanRef.current = onScan;
  allowCode128Ref.current = allowCode128;

  useEffect(() => {
    let isMounted = true;
    let currentScanner: ScannerInstance | null = null;
    setIsLoading(true);
    setErrorMessage(null);

    const formatsToSupport = [
      ...(scannerSettings.symbologies.qrCode ? [Html5QrcodeSupportedFormats.QR_CODE] : []),
      ...(scannerSettings.symbologies.dataMatrix ? [Html5QrcodeSupportedFormats.DATA_MATRIX] : []),
      ...(allowCode128Ref.current && scannerSettings.symbologies.code128
        ? [Html5QrcodeSupportedFormats.CODE_128]
        : []),
    ];

    const scannerConfig = {
      fps: 15,
      qrbox: { width: 250, height: 250 },
      aspectRatio: 1.0,
      formatsToSupport,
    };

    const handleSuccess = (decodedText: string) => {
      if (pausedRef.current) return;

      if (decodedText.startsWith("WAN:")) {
        if (!allowCode128Ref.current) return;
        if (!WAN_UUID_PATTERN.test(decodedText)) return;
      }

      // The workflow pauses after every accepted decode to prevent duplicate
      // physical scans. `continuousStream` remains an admin preference for
      // future scanner hardware that can resume explicitly; it must not weaken
      // this approved duplicate-protection contract.
      if (currentScanner?.pause) {
        currentScanner.pause();
      }
      if (scannerSettings.hapticFeedback && typeof navigator !== "undefined" && "vibrate" in navigator) {
        navigator.vibrate(80);
      }
      if (scannerSettings.audioAlertTone) {
        try {
          const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
          if (AudioCtx) {
            const context = new AudioCtx();
            const oscillator = context.createOscillator();
            const gain = context.createGain();
            oscillator.frequency.value = 800;
            gain.gain.setValueAtTime(0.15, context.currentTime);
            oscillator.connect(gain);
            gain.connect(context.destination);
            oscillator.start();
            oscillator.stop(context.currentTime + 0.1);
          }
        } catch {
          // Optional feedback must never block scan acceptance.
        }
      }
      onScanRef.current(decodedText);
    };

    const handleError = (_errorMessage: string) => {
      // Ignore normal per-frame non-matches
    };

    async function initAndStart() {
      try {
        const scannerInstance = createScanner(elementId, {
          formatsToSupport,
          verbose: false,
        });

        if (!scannerInstance) {
          if (isMounted) {
            setIsLoading(false);
            setErrorMessage("The camera scanner could not start. Tap Retry camera to try again.");
          }
          return;
        }

        currentScanner = scannerInstance;

        if (typeof scannerInstance.render === "function") {
          scannerInstance.render(handleSuccess, handleError);
          if (isMounted) setIsLoading(false);
          return;
        }

        if (typeof scannerInstance.start !== "function") {
          if (isMounted) setIsLoading(false);
          return;
        }

        // 1. Determine camera device to use
        let targetCamera: string | object = selectedCameraId
          ? selectedCameraId
          : { facingMode: "environment" };

        if (!selectedCameraId && typeof Html5Qrcode.getCameras === "function") {
          try {
            const rawDevices = await Html5Qrcode.getCameras();
            if (rawDevices && rawDevices.length > 0) {
              const deviceList = rawDevices.map((d) => ({
                id: d.id,
                label: d.label || `Camera ${d.id.slice(0, 5)}`,
              }));
              if (isMounted) setCameras(deviceList);

              const rearCam = deviceList.find((c) =>
                /back|rear|environment|facing\s*back/i.test(c.label),
              );
              targetCamera = rearCam ? rearCam.id : deviceList[0].id;
            }
          } catch {
            // Enumeration failed — keep facingMode constraint
          }
        }

        if (!isMounted) return;

        // 2. Start video stream
        try {
          await scannerInstance.start(
            targetCamera,
            scannerConfig,
            handleSuccess,
            handleError,
          );
          await applyCameraPreferences(scannerInstance);
          if (isMounted) {
            setIsLoading(false);
            setErrorMessage(null);
          }
        } catch {
          if (!isMounted) return;
          // Fallback to user facing camera / webcam
          try {
            await scannerInstance.start(
              { facingMode: "user" },
              scannerConfig,
              handleSuccess,
              handleError,
            );
            await applyCameraPreferences(scannerInstance);
            if (isMounted) {
              setIsLoading(false);
              setErrorMessage(null);
            }
          } catch (fallbackErr: unknown) {
            if (!isMounted) return;
            setIsLoading(false);
            const errText = fallbackErr instanceof Error ? fallbackErr.message : String(fallbackErr);
            if (/permission|notallowed|denied/i.test(errText)) {
              setErrorMessage(
                "Camera permission was blocked. Please allow camera access in your browser and tap Retry.",
              );
            } else if (/secure|https|insecure/i.test(errText)) {
              setErrorMessage(
                "Camera access requires a secure connection. Open WIMS over HTTPS or ask a supervisor for help.",
              );
            } else if (/notfound|overconstrained|no camera/i.test(errText)) {
              setErrorMessage(
                "No camera was detected. Check the camera connection or use the manual entry option if available.",
              );
            } else {
              setErrorMessage(
                "Could not start video stream. Please check camera permissions and tap Retry.",
              );
            }
          }
        }
      } catch {
        if (!isMounted) return;
        setIsLoading(false);
        setErrorMessage("The camera scanner could not start. Tap Retry camera to try again.");
      }
    }

    async function applyCameraPreferences(scannerInstance: ScannerInstance) {
      if (!scannerInstance.applyVideoConstraints) return;

      // Camera capabilities are device/browser-specific. Apply each optional
      // preference only when the active track advertises support; a rejected
      // optional constraint must never prevent barcode scanning.
      if (scannerSettings.torchDefault) {
        try {
          const capabilities = scannerInstance.getRunningTrackCameraCapabilities?.();
          if (capabilities?.torchFeature?.().isSupported()) {
            await scannerInstance.applyVideoConstraints({
              advanced: [{ torch: true }],
            } as unknown as MediaTrackConstraints);
          }
        } catch {
          // Torch is an enhancement, not a scanner prerequisite.
        }
      }

      if (scannerSettings.tapToFocus) {
        try {
          await scannerInstance.applyVideoConstraints({
            advanced: [{ focusMode: "continuous" }],
          } as unknown as MediaTrackConstraints);
        } catch {
          // Focus mode is not available on every browser/camera combination.
        }
      }
    }

    initAndStart();

    return () => {
      isMounted = false;
      if (currentScanner) {
        try {
          if (currentScanner.isScanning && currentScanner.stop) {
            currentScanner
              .stop()
              .then(() => {
                currentScanner?.clear?.();
              })
              .catch(() => {});
          } else if (currentScanner.clear) {
            currentScanner.clear().catch?.(() => {});
          }
        } catch {}
      }
    };
  }, [selectedCameraId, retryCount]);

  return (
    <div className="w-full max-w-md mx-auto">
      <style>{`
        #${elementId} {
          border: none !important;
        }
        #${elementId} video {
          width: 100% !important;
          max-height: 320px !important;
          object-fit: cover !important;
          border-radius: 0.75rem !important;
        }
        #${elementId} img {
          display: none !important;
        }
        #${elementId}__scan_region {
          min-height: 240px;
        }
      `}</style>

      {/* Camera device switcher if multiple cameras available */}
      {cameras.length > 1 && (
        <div className="mb-3 flex flex-col gap-2">
          <label htmlFor={cameraSelectId} className="flex items-center gap-2 font-label text-body-md font-semibold text-on-surface">
            <Camera size={20} aria-hidden="true" /> Camera source
          </label>
          <SearchableSelect
            id={cameraSelectId}
            value={selectedCameraId ?? ""}
            onChange={(e) => setSelectedCameraId(e.target.value)}
            className="min-h-14 w-full rounded-lg border border-outline-variant bg-surface-white px-3 font-body text-body-md text-on-surface focus:outline-hidden focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2"
          >
            {cameras.map((cam, idx) => (
              <option key={cam.id} value={cam.id}>
                {cam.label || `Camera ${idx + 1}`}
              </option>
            ))}
          </SearchableSelect>
        </div>
      )}

      {/* Relative container holding scanner element and overlay */}
      <div className="relative min-h-[280px] w-full overflow-hidden rounded-xl bg-slate-900">
        {/* The scanner element is ALWAYS in the DOM so html5-qrcode can measure dimensions */}
        <div id={elementId} className={errorMessage && !isLoading ? "absolute inset-0 invisible w-full" : "w-full"} />

        {/* Loading overlay */}
        {isLoading && (
          <div role="status" aria-busy="true" className="absolute inset-0 z-10 flex flex-col items-center justify-center gap-2 bg-surface-white p-4 text-center text-on-surface">
            <div data-testid="camera-loading-skeleton" aria-hidden="true" className="mb-2 w-full max-w-48 space-y-2">
              <Skeleton surface="floor" className="h-16 w-full motion-reduce:animate-none" />
              <Skeleton surface="floor" className="h-3 w-3/4 motion-reduce:animate-none" />
            </div>
            <p className="font-heading text-body-md font-semibold">
              Starting camera…
            </p>
            <p className="font-body text-body-md">
              Allow camera access in your browser if prompted.
            </p>
          </div>
        )}

        {/* Error overlay */}
        {errorMessage && !isLoading && (
          <div role="alert" className="relative z-10 flex min-h-[280px] flex-col items-center justify-center bg-surface-white p-4 text-center text-on-surface">
            <AlertCircle className="h-8 w-8 shrink-0 text-error" aria-hidden="true" />
            <p className="mt-2 font-heading text-body-lg font-bold">
              Camera unavailable
            </p>
            <p className="mt-1 max-w-xs font-body text-body-md">
              {errorMessage}
            </p>
            <button
              type="button"
              onClick={() => setRetryCount((c) => c + 1)}
              className="mt-3 inline-flex min-h-11 w-full shrink-0 items-center justify-center gap-2 rounded-lg bg-primary px-4 font-label text-body-md font-semibold text-white hover:bg-primary-hover focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2"
            >
              <RefreshCw size={20} aria-hidden="true" /> Retry camera
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
