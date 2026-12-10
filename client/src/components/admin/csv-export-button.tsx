"use client";

import { useState } from "react";
import { Download, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";

interface CsvExportButtonProps {
  endpointPath: string;
  queryString?: string;
  filename: string;
  label?: string;
}

const getApiBaseUrl = (): string => {
  // Same-origin architecture (Stage 17C): exports are fetched from this
  // app's public origin; next.config.ts rewrites /api/* to the backend.
  return "";
};

export function CsvExportButton({
  endpointPath,
  queryString = "",
  filename,
  label = "Export CSV",
}: CsvExportButtonProps) {
  const [isExporting, setIsExporting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleExport = async () => {
    setIsExporting(true);
    setError(null);
    try {
      const base = getApiBaseUrl();
      const url = `${base}${endpointPath}${queryString ? `?${queryString}` : ""}`;
      const response = await fetch(url, {
        method: "GET",
        credentials: "include",
      });

      if (!response.ok) {
        setError("Export failed. Please verify your session and filters.");
        return;
      }

      const blob = await response.blob();
      const objectUrl = URL.createObjectURL(blob);
      const anchor = document.createElement("a");
      anchor.href = objectUrl;
      anchor.download = filename;
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      URL.revokeObjectURL(objectUrl);
    } catch {
      setError("Network error while exporting CSV.");
    } finally {
      setIsExporting(false);
    }
  };

  return (
    <div className="flex flex-col items-end gap-1">
      <Button
        type="button"
        variant="outline"
        size="sm"
        disabled={isExporting}
        onClick={() => void handleExport()}
      >
        {isExporting ? (
          <Loader2 className="size-3.5 animate-spin" />
        ) : (
          <Download className="size-3.5" />
        )}
        <span>{isExporting ? "Exporting..." : label}</span>
      </Button>
      {error ? <span className="text-xs text-destructive">{error}</span> : null}
    </div>
  );
}
