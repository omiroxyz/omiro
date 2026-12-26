"use client";

import { useState } from "react";

/** A full address or hash with a copy button. It wraps on small screens instead of being cut. */
export function CopyLine({ value, href }: { value: string; href?: string }) {
  const [done, setDone] = useState(false);
  return (
    <span className="copyline">
      {href ? <a href={href} target="_blank" rel="noreferrer">{value}</a> : <code>{value}</code>}
      <button
        type="button"
        onClick={() =>
          navigator.clipboard.writeText(value).then(
            () => {
              setDone(true);
              setTimeout(() => setDone(false), 1500);
            },
            () => undefined,
          )
        }
      >
        {done ? "Copied" : "Copy"}
      </button>
    </span>
  );
}
