import { redirect } from "next/navigation";

/** The retired carton-scan route enters the approved pallet receiving workflow. */
export default async function LegacyReceivingRoute({ params, searchParams }: { params: Promise<{ wrrId: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { wrrId } = await params;
  const query = new URLSearchParams();
  for (const [key, value] of Object.entries(await searchParams)) {
    if (Array.isArray(value)) value.forEach((entry) => query.append(key, entry));
    else if (typeof value === "string") query.set(key, value);
  }
  const suffix = query.size ? `?${query.toString()}` : "";
  redirect(`/receiving/${wrrId}/receive/pallet/new${suffix}`);
}