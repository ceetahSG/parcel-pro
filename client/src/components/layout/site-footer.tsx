import Link from "next/link";
import { MapPin, Package } from "lucide-react";

const exploreLinks = [
  { label: "Track a parcel", href: "/track" },
  { label: "Features", href: "/#features" },
  { label: "How it works", href: "/#how-it-works" },
  { label: "Drop-off branches", href: "/#branches" },
];

const accountLinks = [
  { label: "Sign in", href: "/login" },
  { label: "Create account", href: "/register" },
];

const services = [
  "Public Tracking ID search",
  "Upfront fee calculator",
  "Cash on delivery",
  "Customer, operator and admin portals",
];

export function SiteFooter() {
  return (
    <footer className="border-t bg-muted/40">
      <div className="mx-auto grid w-full max-w-6xl gap-10 px-4 py-12 sm:px-6 md:grid-cols-2 lg:grid-cols-[1.6fr_1fr_1fr_1.2fr]">
        <div className="space-y-3">
          <Link
            href="/"
            className="flex items-center gap-2 font-semibold tracking-tight"
          >
            <span className="flex size-8 items-center justify-center rounded-lg bg-primary text-primary-foreground">
              <Package aria-hidden className="size-4" />
            </span>
            <span>ParcelPro</span>
          </Link>
          <p className="max-w-xs text-sm text-muted-foreground">
            Courier management for Bangla Express Courier Ltd. — book, track and
            deliver parcels across Bangladesh.
          </p>
          <p className="flex items-center gap-2 text-sm text-muted-foreground">
            <MapPin aria-hidden className="size-3.5" />
            Dhaka, Bangladesh
          </p>
        </div>

        <nav aria-label="Explore" className="space-y-3">
          <p className="text-sm font-semibold">Explore</p>
          <ul className="space-y-2 text-sm text-muted-foreground">
            {exploreLinks.map((link) => (
              <li key={link.href}>
                <Link href={link.href} className="transition-colors hover:text-foreground">
                  {link.label}
                </Link>
              </li>
            ))}
          </ul>
        </nav>

        <nav aria-label="Account" className="space-y-3">
          <p className="text-sm font-semibold">Account</p>
          <ul className="space-y-2 text-sm text-muted-foreground">
            {accountLinks.map((link) => (
              <li key={link.href}>
                <Link href={link.href} className="transition-colors hover:text-foreground">
                  {link.label}
                </Link>
              </li>
            ))}
          </ul>
        </nav>

        <div className="space-y-3">
          <p className="text-sm font-semibold">Services</p>
          <ul className="space-y-2 text-sm text-muted-foreground">
            {services.map((service) => (
              <li key={service}>{service}</li>
            ))}
          </ul>
        </div>
      </div>

      <div className="border-t">
        <div className="mx-auto flex w-full max-w-6xl flex-col gap-1 px-4 py-4 text-xs text-muted-foreground sm:flex-row sm:items-center sm:justify-between sm:px-6">
          <p>© 2026 Bangla Express Courier Ltd. All rights reserved.</p>
          <p>ParcelPro courier platform</p>
        </div>
      </div>
    </footer>
  );
}
