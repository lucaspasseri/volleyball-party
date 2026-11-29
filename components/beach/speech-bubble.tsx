"use client";

import { motion, useReducedMotion } from "motion/react";

export function SpeechBubble({ message, anchor }: { message: string; anchor?: string }) {
  const reduced = useReducedMotion();
  return (
    <div
      className={anchor ? "speech-bubble speech-bubble-on-map" : "speech-bubble"}
      data-speech-anchor={anchor}
      aria-hidden="true"
    >
      <motion.div
        className="speech-bubble-note"
        initial={reduced ? false : { opacity: 0, scale: 0.94 }}
        animate={{ opacity: 1, scale: 1 }}
        exit={reduced ? undefined : { opacity: 0, scale: 0.94 }}
        transition={{ duration: reduced ? 0 : 0.15 }}
      >
        {message}
      </motion.div>
    </div>
  );
}
