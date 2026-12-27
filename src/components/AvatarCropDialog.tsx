import { useEffect, useRef, useState } from 'react';
import type { Lang } from '../i18n';
import { t } from '../i18n';
import { accountText } from './account-copy';
import { Button } from './ui/button';
import { Dialog, DialogContent, DialogTitle, DialogDescription } from './ui/dialog';

export function AvatarCropDialog({
  file,
  lang,
  onCrop,
  onCancel,
  onError,
}: {
  file: File;
  lang: Lang;
  onCrop: (file: File) => void;
  onCancel: () => void;
  onError: () => void;
}) {
  const text = (key: Parameters<typeof accountText>[1]) => accountText(lang, key);
  const canvas = useRef<HTMLCanvasElement>(null);
  const drag = useRef<{ x: number; y: number; panX: number; panY: number } | null>(null);
  const [image, setImage] = useState<ImageBitmap>();
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    let disposed = false;
    let bitmap: ImageBitmap | undefined;
    createImageBitmap(file)
      .then((value) => {
        bitmap = value;
        if (disposed) value.close();
        else setImage(value);
      })
      .catch(() => {
        if (!disposed) onError();
      });
    return () => {
      disposed = true;
      bitmap?.close();
    };
  }, [file]);
  const scale = image ? Math.max(256 / image.width, 256 / image.height) * zoom : 1;
  const limit = (value: number, max: number) => Math.max(-max, Math.min(max, value));
  const x = image ? limit(pan.x, (image.width * scale - 256) / 2) : 0;
  const y = image ? limit(pan.y, (image.height * scale - 256) / 2) : 0;
  useEffect(() => {
    if (!image || !canvas.current) return;
    const ctx = canvas.current.getContext('2d');
    if (!ctx) return;
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, 512, 512);
    ctx.drawImage(
      image,
      (128 + x - (image.width * scale) / 2) * 2,
      (128 + y - (image.height * scale) / 2) * 2,
      image.width * scale * 2,
      image.height * scale * 2,
    );
  }, [image, scale, x, y]);
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !busy) onCancel();
      }}
    >
      <DialogContent
        className="account-dialog avatar-crop-dialog"
        showCloseButton={false}
        onEscapeKeyDown={(e) => {
          if (busy) e.preventDefault();
        }}
        onInteractOutside={(e) => {
          if (busy) e.preventDefault();
        }}
      >
        <DialogTitle>{text('crop')}</DialogTitle>
        <DialogDescription>{text('cropBody')}</DialogDescription>
        <canvas
          ref={canvas}
          width="512"
          height="512"
          tabIndex={0}
          aria-label={text('cropBody')}
          onPointerDown={(e) => {
            if (!image || busy) return;
            e.currentTarget.setPointerCapture(e.pointerId);
            drag.current = { x: e.clientX, y: e.clientY, panX: x, panY: y };
          }}
          onPointerMove={(e) => {
            if (!drag.current || busy) return;
            const ratio = 256 / e.currentTarget.getBoundingClientRect().width;
            setPan({
              x: drag.current.panX + (e.clientX - drag.current.x) * ratio,
              y: drag.current.panY + (e.clientY - drag.current.y) * ratio,
            });
          }}
          onPointerUp={() => {
            drag.current = null;
            setPan({ x, y });
          }}
          onPointerCancel={() => {
            drag.current = null;
          }}
          onKeyDown={(e) => {
            const delta = (
              {
                ArrowLeft: [-8, 0],
                ArrowRight: [8, 0],
                ArrowUp: [0, -8],
                ArrowDown: [0, 8],
              } as Record<string, number[]>
            )[e.key];
            if (delta && !busy) {
              e.preventDefault();
              setPan({ x: x + delta[0], y: y + delta[1] });
            }
          }}
        />
        <label className="crop-zoom">
          {text('zoom')}
          <input
            type="range"
            min="1"
            max="3"
            step="0.01"
            value={zoom}
            disabled={busy || !image}
            onChange={(e) => {
              setPan({ x, y });
              setZoom(Number(e.target.value));
            }}
          />
        </label>
        <div className="account-dialog-actions">
          <Button variant="outline" disabled={busy} onClick={onCancel}>
            {text('cancel')}
          </Button>
          <Button
            disabled={!image || busy}
            onClick={async () => {
              if (!canvas.current) return;
              setBusy(true);
              const blob = await new Promise<Blob | null>((resolve) =>
                canvas.current!.toBlob(resolve, 'image/webp', 0.9),
              );
              if (blob) onCrop(new File([blob], 'avatar.webp', { type: blob.type }));
              else {
                setBusy(false);
                onError();
              }
            }}
          >
            {busy ? t(lang, 'saving') : text('useCrop')}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
