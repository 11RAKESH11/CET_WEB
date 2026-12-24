"use client";

import { useEffect } from "react";
import { sendLeftovers } from "./exam-session";

/** Sends answers a closed test left on this device. Shows nothing. */
export function Leftovers({ studentId }: { studentId: string }) {
  useEffect(() => void sendLeftovers(studentId), [studentId]);
  return null;
}
