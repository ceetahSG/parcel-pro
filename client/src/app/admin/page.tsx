import type { Metadata } from "next";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";

export const metadata: Metadata = {
  title: "Admin Dashboard",
};

export default function AdminDashboardPage() {
  return (
    <div className="grid gap-4 md:grid-cols-2">
      <Card>
        <CardHeader>
          <CardTitle>Administrator Session Verified</CardTitle>
          <CardDescription>
            System-wide administration and staff provisioning APIs are active.
          </CardDescription>
        </CardHeader>
        <CardContent className="text-sm text-muted-foreground">
          Use the protected `/api/v1/admin/*` endpoints to provision branch
          operators, manage user account statuses and enforce branch oversight.
        </CardContent>
      </Card>
    </div>
  );
}
