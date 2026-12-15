"use client";

import { Copy, Download } from "lucide-react";
import { Button } from "../ui/button";
import { useToast } from "../ui/toast";

export function RecoveryCodes({ codes, account }: { codes: string[]; account: string }) {
  const toast = useToast();
  const text = `Recovery codes for ${account}\nEach code works once. Keep them somewhere safe.\n\n${codes.join("\n")}\n`;

  const copy = async () => {
    await navigator.clipboard.writeText(text);
    toast("Recovery codes copied");
  };

  const download = () => {
    const url = URL.createObjectURL(new Blob([text], { type: "text/plain" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = "recovery-codes.txt";
    link.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div>
      <ul className="grid grid-cols-2 gap-2 rounded-xl border border-separator bg-neutral-50 p-4 font-mono text-[15px] tracking-wide">
        {codes.map((c) => (
          <li key={c}>{c}</li>
        ))}
      </ul>
      <div className="mt-3 flex gap-2">
        <Button variant="secondary" size="sm" onClick={copy}>
          <Copy /> Copy
        </Button>
        <Button variant="secondary" size="sm" onClick={download}>
          <Download /> Download
        </Button>
      </div>
    </div>
  );
}
