export function shortIssue(reason: string) {
  if (reason.includes("valid configured weight increment")) return "Weight doesn’t match the barcode";
  if (reason.includes("any saved price profile and allowed weight")) return "No matching price and weight";
  if (reason.includes("Confirm this label before calculating")) return "Awaiting confirmation";
  if (reason.startsWith("Total outputs exceed")) return "Output exceeds input";
  if (reason.includes("has no output label below")) return "Missing output below input";
  if (reason.includes("needs a sheet and column")) return "Missing sheet position";
  if (reason.includes("is heavier than its paired input")) return "Output exceeds paired input";
  if (reason.startsWith("Check the label immediately below")) return "Check the input pair";
  if (reason.includes("more than one saved price")) return "Multiple price matches";
  if (reason.startsWith("Confirmation blocked") || reason.startsWith("The entered weight")) return "Check weight and price";
  return reason.length > 55 ? "Check label details" : reason;
}

export function groupIssues(errors: string[]) {
  const groups = new Map<string, { title:string; reason:string; labels:number[] }>();
  for (const error of errors) {
    const match = /^Label (\d+): (.+)$/.exec(error);
    const reason = match?.[2] ?? error;
    const key = (match ? "label:" : "batch:") + reason;
    const group = groups.get(key) ?? {title:shortIssue(reason),reason,labels:[]};
    if (match && !group.labels.includes(Number(match[1]))) group.labels.push(Number(match[1]));
    groups.set(key,group);
  }
  return [...groups.values()];
}

import type { LabelEntry } from "./production-core";

function queue(entry: LabelEntry) {
  if (entry.confirmed) return "confirmed";
  return entry.reviewReason || entry.weight || entry.unit || entry.printed ? "review" : "unconfirmed";
}

// The summary uses each recipe's original order, before filtering by status.
export function numberLabels(entries: LabelEntry[]) {
  type Item = {entry: LabelEntry; number: number};
  const groups:Record<ReturnType<typeof queue>,Item[]>={review:[],unconfirmed:[],confirmed:[]};
  entries.forEach((entry,i)=>groups[queue(entry)].push({entry,number:i+1}));
  return groups;
}

export function reviewTab(entries: LabelEntry[]) {
  if (entries.some(entry=>queue(entry)==="review")) return "review";
  return entries.some(entry=>!entry.confirmed) ? "unconfirmed" : "confirmed";
}
