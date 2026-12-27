"use client";

import React from "react";
import type { SortingState } from "@tanstack/react-table";
import type { WrrDocumentRow } from "@/lib/db/queries/receiving";
import { WrrDocumentsTable } from "@/components/tables/WrrDocumentsTable";

export function WrrFilterableTable({
  rows,
  total,
  canCreate,
  pageIndex,
  pageSize,
  search,
  sorting,
}: {
  rows: WrrDocumentRow[];
  total: number;
  canCreate: boolean;
  pageIndex: number;
  pageSize: number;
  search: string;
  sorting: SortingState;
}) {
  return <WrrDocumentsTable data={rows} total={total} canCreate={canCreate} pageIndex={pageIndex} pageSize={pageSize} search={search} sorting={sorting} />;
}
