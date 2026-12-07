import Link from "next/link";
import {
  ArrowRight,
  Banknote,
  Building2,
  Calculator,
  CircleCheck,
  Radar,
  ShieldCheck,
  Sparkles,
  Users,
} from "lucide-react";
import { BranchGrid } from "@/components/landing/branch-grid";
import { TrackingSearch } from "@/components/landing/tracking-search";
import { Badge } from "@/components/ui/badge";
import { buttonVariants } from "@/components/ui/button";
import { cn } from "cn";

const coverageStats = [
  { value: "8", label: "divisions covered" },
  { value: "64", label: "districts bookable" },
  { value: "24/7", label: "online booking" },
  { value: "COD", label: "cash on delivery" },
];

const features = [
  {
    icon: Radar,
    title: "Live tracking",
    body: "Follow every hand-off on a public timeline — a Tracking ID is all anyone needs, no login required.",
  },
  {
    icon: Calculator,
    title: "Upfront pricing",
    body: "Enter origin, destination and weight and see the full fee breakdown before you confirm the booking.",
  },
  {
    icon: Banknote,
    title: "Cash on delivery",
    body: "Collect payment on delivery with branch-level COD records, timestamps and reconciliation.",
  },
  {
    icon: Building2,
    title: "Branch network",
    body: "Book from active drop-off branches across the country; each branch runs its own operational queue.",
  },
  {
    icon: ShieldCheck,
    title: "Secure by design",
    body: "Role-based access, HttpOnly session cookies, server-owned roles and immediate account suspension.",
  },
  {
    icon: Users,
    title: "Portals for every role",
    body: "Customers book and pay, operators run branch operations, and admins keep the whole network in view.",
  },
];

const steps = [
  {
    title: "Book online",
    body: "Choose your origin and destination branches, enter sender and receiver details, and see the exact fee before you confirm.",
  },
  {
    title: "Drop off at the branch",
    body: "Hand your parcel over at the origin branch. Every movement is recorded against your Tracking ID.",
  },
  {
    title: "Track it to the door",
    body: "Follow the status in real time and pay online in advance or in cash when the parcel arrives.",
  },
];

function SectionHeading({
  eyebrow,
  title,
  description,
  align = "center",
}: {
  eyebrow: string;
  title: string;
  description?: string;
  align?: "center" | "left";
}) {
  return (
    <div className={cn("max-w-2xl", align === "center" && "mx-auto text-center")}>
      <p className="text-xs font-semibold uppercase tracking-[0.2em] text-muted-foreground">
        {eyebrow}
      </p>
      <h2 className="mt-3 text-3xl font-semibold tracking-tight sm:text-4xl">
        {title}
      </h2>
      {description && (
        <p className="mt-3 text-base leading-7 text-muted-foreground">
          {description}
        </p>
      )}
    </div>
  );
}

export default function Home() {
  return (
    <div className="flex flex-1 flex-col">
      {/* Hero — quick Tracking ID search (PUB-01) */}
      <section
        id="track"
        className="relative overflow-hidden border-b bg-gradient-to-b from-muted/70 to-background"
      >
        <div
          aria-hidden
          className="pointer-events-none absolute inset-x-0 top-0 h-72 bg-[radial-gradient(ellipse_at_top,oklch(0.205_0_0/0.07),transparent_65%)]"
        />
        <div className="relative mx-auto flex w-full max-w-3xl flex-col items-center px-4 py-16 text-center sm:px-6 sm:py-24">
          <Badge variant="outline" className="gap-1.5 bg-background/60">
            <Sparkles aria-hidden className="size-3.5" />
            Bangla Express Courier Ltd.
          </Badge>

          <h1 className="mt-6 text-4xl font-semibold tracking-tight sm:text-5xl lg:text-6xl">
            Send parcels across Bangladesh,
            <span className="block text-muted-foreground">
              know exactly where they are.
            </span>
          </h1>

          <p className="mt-5 max-w-2xl text-base leading-7 text-muted-foreground sm:text-lg">
            Book from any active branch, see your fee before you confirm, and
            follow every step from drop-off to delivery with a single Tracking
            ID.
          </p>

          <div className="mt-9 w-full max-w-xl">
            <TrackingSearch />
          </div>

          <p className="mt-4 text-sm text-muted-foreground">
            Tracking is free and needs no account.{" "}
            <Link
              href="/register"
              className="font-medium text-foreground underline underline-offset-4"
            >
              Create an account
            </Link>{" "}
            to book a parcel.
          </p>
        </div>
      </section>

      {/* Coverage stats */}
      <section className="border-b bg-background">
        <div className="mx-auto grid w-full max-w-6xl grid-cols-2 gap-6 px-4 py-10 sm:px-6 md:grid-cols-4">
          {coverageStats.map((stat) => (
            <div key={stat.label} className="text-center">
              <p className="text-3xl font-semibold tracking-tight">{stat.value}</p>
              <p className="mt-1 text-sm text-muted-foreground">{stat.label}</p>
            </div>
          ))}
        </div>
      </section>

      {/* Features */}
      <section id="features" className="scroll-mt-20 py-16 sm:py-20">
        <div className="mx-auto w-full max-w-6xl px-4 sm:px-6">
          <SectionHeading
            eyebrow="Why ParcelPro"
            title="Everything you need to move a parcel"
            description="From an upfront quote to a live delivery timeline, the whole journey happens in one place."
          />

          <div className="mt-10 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {features.map((feature) => (
              <div
                key={feature.title}
                className="rounded-xl border bg-card p-6 shadow-xs"
              >
                <span className="flex size-9 items-center justify-center rounded-lg bg-muted">
                  <feature.icon aria-hidden className="size-4" />
                </span>
                <h3 className="mt-4 font-medium">{feature.title}</h3>
                <p className="mt-2 text-sm leading-6 text-muted-foreground">
                  {feature.body}
                </p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* How it works */}
      <section
        id="how-it-works"
        className="scroll-mt-20 border-y bg-muted/40 py-16 sm:py-20"
      >
        <div className="mx-auto w-full max-w-6xl px-4 sm:px-6">
          <SectionHeading
            eyebrow="How it works"
            title="Three steps from booking to delivery"
          />

          <div className="mt-10 grid gap-6 md:grid-cols-3">
            {steps.map((step, index) => (
              <div key={step.title} className="relative">
                <span className="flex size-8 items-center justify-center rounded-full bg-primary text-sm font-medium text-primary-foreground">
                  {index + 1}
                </span>
                <h3 className="mt-4 font-medium">{step.title}</h3>
                <p className="mt-2 text-sm leading-6 text-muted-foreground">
                  {step.body}
                </p>
              </div>
            ))}
          </div>

          <div className="mt-10 flex justify-center">
            <Link
              href="/register"
              className={buttonVariants({ variant: "outline", size: "lg" })}
            >
              Start booking
              <ArrowRight aria-hidden />
            </Link>
          </div>
        </div>
      </section>

      {/* Active drop-off branches */}
      <section id="branches" className="scroll-mt-20 py-16 sm:py-20">
        <div className="mx-auto w-full max-w-6xl px-4 sm:px-6">
          <SectionHeading
            eyebrow="Coverage"
            title="Active drop-off branches"
            description="Find the branch you'll book from — only branches that are currently active are listed."
          />

          <div className="mt-10">
            <BranchGrid />
          </div>
        </div>
      </section>

      {/* Call to action */}
      <section className="pb-16 sm:pb-20">
        <div className="mx-auto w-full max-w-6xl px-4 sm:px-6">
          <div className="rounded-2xl bg-primary px-6 py-12 text-center text-primary-foreground sm:px-12">
            <h2 className="text-2xl font-semibold tracking-tight sm:text-3xl">
              Ready to send your first parcel?
            </h2>
            <p className="mx-auto mt-3 max-w-xl text-sm leading-6 opacity-80 sm:text-base">
              Create a customer account in a minute, or sign in to pick up
              where you left off.
            </p>
            <div className="mt-7 flex flex-wrap items-center justify-center gap-3">
              <Link
                href="/register"
                className={cn(
                  buttonVariants({ variant: "secondary", size: "lg" }),
                  "bg-background text-foreground hover:bg-background/90",
                )}
              >
                Create account
              </Link>
              <Link
                href="/login"
                className={cn(
                  buttonVariants({ variant: "outline", size: "lg" }),
                  "border-primary-foreground/30 bg-transparent text-primary-foreground hover:bg-primary-foreground/10 hover:text-primary-foreground",
                )}
              >
                Sign in
              </Link>
            </div>
            <p className="mt-6 flex items-center justify-center gap-2 text-xs opacity-70">
              <CircleCheck aria-hidden className="size-3.5" />
              Staff accounts are provisioned by your branch administrator.
            </p>
          </div>
        </div>
      </section>
    </div>
  );
}
