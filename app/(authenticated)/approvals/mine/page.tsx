import { redirect } from "next/navigation";

export default function MyApprovalRequestsRedirect() {
  redirect("/approvals?view=mine");
}
