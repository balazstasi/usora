"use client";

import { Check, Copy, ShareNetwork } from "@phosphor-icons/react";
import { motion } from "motion/react";
import { QRCodeSVG } from "qrcode.react";
import { useState, type ReactNode } from "react";
import { Button } from "./ui";

export function QrCard({ value, title, children, testId = "claim-link" }: { value: string; title: string; children?: ReactNode; testId?: string }) {
  return (
    <motion.div initial={{ rotate: -8, scale: 0.7 }} animate={{ rotate: -2, scale: 1 }} className="pop mt-6 rounded-[28px] bg-white p-5" data-testid={testId} data-url={value}>
      <QRCodeSVG value={value} size={196} level="M" title={title} className="mx-auto" />
      {children}
    </motion.div>
  );
}

export function useCopy() {
  const [copied, setCopied] = useState(false);
  const copy = async (text: string) => {
    await navigator.clipboard.writeText(text);
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  };
  return [copied, copy] as const;
}

export function ShareButtons({ url, text, label = "Copy link" }: { url: string; text: string; label?: string }) {
  const [copied, copy] = useCopy();
  return (
    <div className="flex gap-3">
      <Button tone="sun" icon={copied ? <Check size={24} weight="bold" /> : <Copy size={24} weight="bold" />} onClick={() => copy(url)}>
        {copied ? "Copied" : label}
      </Button>
      {"share" in navigator && (
        <Button tone="white" className="!w-[70px] shrink-0 !px-0" aria-label="Share" onClick={() => navigator.share({ title: "Usora", text, url }).catch(() => {})}>
          <ShareNetwork size={26} weight="fill" />
        </Button>
      )}
    </div>
  );
}
