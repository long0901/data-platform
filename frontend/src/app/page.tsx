import Link from "next/link";
import { PageContainer } from "@/components/ui/PageContainer";
import { Button } from "@/components/ui/Button";

export default function Home() {
  return (
    <PageContainer>
      <div className="flex flex-col items-center justify-center gap-6 py-16 text-center">
        <span className="rounded-full border border-blue-100 bg-blue-50 px-3 py-1 text-xs font-semibold text-primary">
          Declarative Data Platform v2.0
        </span>
        <h1 className="text-3xl font-bold tracking-tight text-text-primary sm:text-4xl">
          Declarative Data Platform
        </h1>
        <p className="max-w-2xl text-base text-text-secondary">
          Orchestrate dlt ingestion, dbt transformation models, and Airflow DAGs with standardized declarative Plan & Apply workflows.
        </p>
        <div className="flex gap-4 pt-4">
          <Link href="/workspace">
            <Button variant="primary" size="lg">
              Go to Workspace
            </Button>
          </Link>
          <Link href="/dlt">
            <Button variant="secondary" size="lg">
              Explore Sources
            </Button>
          </Link>
        </div>
      </div>
    </PageContainer>
  );
}
