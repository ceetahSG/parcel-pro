import type { Metadata } from "next";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";

export const metadata: Metadata = {
  title: "Operator Dashboard",
};

export default function OperatorDashboardPage() {
  return (
    <div className="grid gap-4 md:grid-cols-2">
      <Card>
        <CardHeader>
          <CardTitle>Operator Session Verified</CardTitle>
          <CardDescription>
            Access is restricted exclusively to your assigned active branch.
          </CardDescription>
        </CardHeader>
        <CardContent className="text-sm text-muted-foreground">
          Branch parcel intake, dispatch, delivery confirmation and COD
          collection workflows will be integrated in the operator phase.
        </CardContent>
      </Card>
    </div>
  );
}
