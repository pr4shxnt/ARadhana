import type { InventoryReport } from './inventory.js';
import type { ConversionAnomaly, ConversionPlan } from './convert.js';

export interface RedactedConversionReport {
  schemaVersion: '1.0.0';
  sourceId: string;
  sourceMode: 'mongo' | 'snapshot';
  sourceLocationRedacted: string;
  capturedAt: string;
  consistencyMethod: string;
  readOnlyVerification: string;
  snapshotDigest: string;
  promotable: boolean;
  blockingAnomalyCount: number;
  warningAnomalyCount: number;
  inventory: InventoryReport;
  expectedCounts: Record<string, number>;
  expectedFinancials: {
    globalEarned: number;
    globalRedeemed: number;
    globalBalance: number;
    userWalletCount: number;
  };
  anomalies: ConversionAnomaly[];
}

export function buildRedactedReport(
  inventory: InventoryReport,
  conversion: ConversionPlan,
): RedactedConversionReport {
  const blocking = conversion.anomalies.filter((a) => a.severity === 'blocking');
  const warnings = conversion.anomalies.filter((a) => a.severity === 'warning');

  return {
    schemaVersion: '1.0.0',
    sourceId: inventory.sourceId,
    sourceMode: inventory.sourceMode,
    sourceLocationRedacted: inventory.sourceLocationRedacted,
    capturedAt: inventory.capturedAt,
    consistencyMethod: inventory.consistencyMethod,
    readOnlyVerification: inventory.readOnlyVerification,
    snapshotDigest: inventory.snapshotDigest,
    promotable: conversion.promotable,
    blockingAnomalyCount: blocking.length,
    warningAnomalyCount: warnings.length,
    inventory,
    expectedCounts: conversion.expectedCounts,
    expectedFinancials: {
      globalEarned: conversion.expectedFinancials.globalEarned,
      globalRedeemed: conversion.expectedFinancials.globalRedeemed,
      globalBalance: conversion.expectedFinancials.globalBalance,
      userWalletCount: Object.keys(conversion.expectedFinancials.byUser).length,
    },
    anomalies: conversion.anomalies,
  };
}
