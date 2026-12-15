"use client";

import { Copy } from "lucide-react";
import { Alert } from "@/components/ui/feedback";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { useToast } from "@/components/ui/toast";

export function TemporaryPasswordDialog({ open, onClose, name, password }: { open: boolean; onClose: () => void; name: string; password: string }) {
  const toast = useToast();
  return (
    <Dialog
      open={open}
      onClose={onClose}
      title="Temporary password"
      description={`Give this to ${name} in person. They'll choose their own password when they first sign in.`}
      footer={<Button onClick={onClose}>Done</Button>}
    >
      <div className="flex items-center gap-2 rounded-xl border border-separator bg-neutral-50 p-3">
        <code className="flex-1 font-mono text-lg tracking-wide break-all select-all">{password}</code>
        <Button
          variant="secondary"
          size="sm"
          onClick={async () => {
            await navigator.clipboard.writeText(password);
            toast("Password copied");
          }}
        >
          <Copy /> Copy
        </Button>
      </div>
      <div className="mt-3">
        <Alert tone="warning">This is the only time it's shown. Don't send it by chat or email.</Alert>
      </div>
    </Dialog>
  );
}
