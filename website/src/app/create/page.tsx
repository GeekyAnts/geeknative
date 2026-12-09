import type { Metadata } from "next";
import Link from "next/link";
import { JsonLd } from "@/components/articles/JsonLd";
import { CreateConfigurator } from "@/components/create/CreateConfigurator";
import { Arrow, Eyebrow, Stop } from "@/components/ui/primitives";
import { absoluteUrl, breadcrumbs, ogImage } from "@/lib/seo";

const title = "Create";
const heading = "Build the create command";
const description =
  "Choose the apps, where product state lives, and how closely the apps match. Copy a geeknative create command with every flag filled in.";

export const metadata: Metadata = {
  title,
  description,
  alternates: { canonical: absoluteUrl("/create/") },
  openGraph: { title: `${heading} · geeknative`, description, url: absoluteUrl("/create/"), images: [ogImage] },
};

export default function Page() {
  const structured = [
    {
      "@context": "https://schema.org",
      "@type": "WebApplication",
      name: "geeknative create",
      applicationCategory: "DeveloperApplication",
      description,
      url: absoluteUrl("/create/"),
      offers: { "@type": "Offer", price: "0", priceCurrency: "USD" },
    },
    breadcrumbs([
      { name: "Home", path: "/" },
      { name: title, path: "/create/" },
    ]),
  ];

  return (
    <div className="pb-24 pt-10 lg:pt-14">
      <JsonLd data={structured} />
      <header className="grid grid-cols-1 gap-y-8 border-b border-line pb-12 xl:grid-cols-12 xl:gap-x-6">
        <div className="xl:col-span-8">
          <Eyebrow className="text-muted">{title}</Eyebrow>
          <h1 className="mt-6 display-l">
            {heading}
            <Stop />
          </h1>
        </div>
        <p className="text-[1.125rem] leading-[1.55] text-ink/70 xl:col-span-4 xl:self-end">{description}</p>
      </header>
      <CreateConfigurator />
      <div className="mt-16 flex flex-wrap gap-x-10 gap-y-4 border-t border-line pt-8">
        <Link href="/docs/start-here/quick-start/" className="group inline-flex items-center gap-2 text-[15px] font-medium">
          <span className="bg-[linear-gradient(currentColor,currentColor)] bg-[length:0%_1px] bg-left-bottom bg-no-repeat pb-0.5 transition-[background-size] duration-500 ease-[var(--ease-expo)] group-hover:bg-[length:100%_1px]">
            Read the quick start
          </span>
          <Arrow className="transition-transform duration-500 ease-[var(--ease-expo)] group-hover:translate-x-1" />
        </Link>
        <Link href="/docs/reference/cli/#create" className="group inline-flex items-center gap-2 text-[15px] font-medium">
          <span className="bg-[linear-gradient(currentColor,currentColor)] bg-[length:0%_1px] bg-left-bottom bg-no-repeat pb-0.5 transition-[background-size] duration-500 ease-[var(--ease-expo)] group-hover:bg-[length:100%_1px]">
            CLI reference
          </span>
          <Arrow className="transition-transform duration-500 ease-[var(--ease-expo)] group-hover:translate-x-1" />
        </Link>
      </div>
    </div>
  );
}
