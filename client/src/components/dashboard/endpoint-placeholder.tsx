import { Construction } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";

interface EndpointPlaceholderProps {
  title: string;
  description: string;
  /** The API contract this section will use (docs/api-design.md). */
  endpoint?: string;
  /** Why it is empty right now / when it ships. */
  note?: string;
}

/**
 * Clearly documented placeholder for a dashboard section whose backend
 * endpoint does not exist yet. Never shows fabricated live data.
 */
export function EndpointPlaceholder({
  title,
  description,
  endpoint,
  note,
}: EndpointPlaceholderProps) {
  return (
    <Card>
      <CardHeader>
        <div className="flex items-center gap-2">
          <Construction className="size-4 text-muted-foreground" aria-hidden />
          <CardTitle>{title}</CardTitle>
        </div>
        <CardDescription>{description}</CardDescription>
      </CardHeader>
      <CardContent className="space-y-3">
        {endpoint ? (
          <div className="flex flex-wrap items-center gap-2">
            <Badge variant="outline" className="font-mono">
              {endpoint}
            </Badge>
            <span className="text-xs text-muted-foreground">not implemented yet</span>
          </div>
        ) : null}
        {note ? <p className="text-sm text-muted-foreground">{note}</p> : null}
      </CardContent>
    </Card>
  );
}
