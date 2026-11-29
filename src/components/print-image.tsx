"use client";

import { useState } from "react";
import Image from "next/image";

/**
 * A print's thumbnail, hot-linked from the source site. Those image servers
 * sometimes fail for a moment (Cults3D generates a size the first time it's
 * asked for), which used to leave the browser's broken-image icon on the
 * card. One retry after a short pause, then a plain "No image" state.
 */
const RETRY_AFTER_MS = 2500;

type State = "first" | "waiting" | "retry" | "failed";

interface PrintImageProps {
  src: string;
  showLabel?: boolean;
  /** Called once if the image still won't load after the retry. */
  onFailed?: () => void;
}

function RetryingImage({ src, showLabel = true, onFailed }: PrintImageProps) {
  const [state, setState] = useState<State>("first");

  if (state === "waiting" || state === "failed") {
    return (
      <div className="w-full h-full flex items-center justify-center text-muted-foreground text-xs bed-grid">
        {state === "failed" && showLabel ? "No image" : null}
      </div>
    );
  }
  return (
    <Image
      src={src}
      alt=""
      fill
      className="object-cover"
      unoptimized
      onError={() => {
        if (state === "retry") {
          setState("failed");
          onFailed?.();
          return;
        }
        setState("waiting");
        setTimeout(() => setState("retry"), RETRY_AFTER_MS);
      }}
    />
  );
}

export function PrintImage(props: PrintImageProps) {
  // Keyed by src so a changed thumbnail starts over instead of staying failed.
  return <RetryingImage key={props.src} {...props} />;
}
