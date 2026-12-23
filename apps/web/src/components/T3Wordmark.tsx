import type { SVGProps } from "react";

/**
 * The H3 logo. It keeps upstream's component name so its call sites merge cleanly. The view box
 * trims the file's transparent margin only: the artwork itself is never cropped or recoloured.
 */
export function T3Wordmark(props: SVGProps<SVGSVGElement>) {
  return (
    <svg {...props} viewBox="180 305 1282 1009" xmlns="http://www.w3.org/2000/svg">
      <image href="/h3-code-logo.png" width="1600" height="1600" />
    </svg>
  );
}
