import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { PlanResult } from "@/lib/api";

const testState = vi.hoisted(() => ({
  reviewButtonOnClick: undefined as (() => void) | undefined,
}));

vi.mock("@/components/ui/Modal", () => ({
  Modal: ({
    isOpen,
    title,
    children,
  }: {
    isOpen: boolean;
    title: React.ReactNode;
    children: React.ReactNode;
  }) => isOpen ? (
    <section>
      <h1>{title}</h1>
      {children}
    </section>
  ) : null,
}));

vi.mock("@/components/ui/Button", () => ({
  Button: ({
    children,
    onClick,
    ...props
  }: React.ButtonHTMLAttributes<HTMLButtonElement>) => {
    if (children === "Apply deletion") {
      testState.reviewButtonOnClick = onClick as (() => void) | undefined;
    }
    return <button onClick={onClick} {...props}>{children}</button>;
  },
}));

import { SourceDeletePlanReviewDialog } from "@/features/ingestion/components/SourceDeletePlanReviewDialog";

const deletePlan: PlanResult = {
  plan_id: "plan-delete-orders",
  errors: [],
  warnings: ["Downstream model mart.orders will become orphaned."],
  summary: {
    insert: 0,
    update: 0,
    delete: 1,
    no_change: 2,
  },
  details: [
    {
      key: "source:orders",
      kind: "source",
      name: "orders",
      action: "delete",
      reason: "Source removed from the declarative bundle",
    },
  ],
};

describe("SourceDeletePlanReviewDialog", () => {
  beforeEach(() => {
    testState.reviewButtonOnClick = undefined;
  });

  it("does not apply a delete plan before explicit approval", async () => {
    const onApply = vi.fn();

    const initialHtml = renderToStaticMarkup(
      <SourceDeletePlanReviewDialog
        plan={deletePlan}
        onApply={onApply}
        onClose={vi.fn()}
      />,
    );

    expect(initialHtml).toContain("Review deletion changes");
    expect(initialHtml).toContain("Downstream model mart.orders will become orphaned.");
    expect(initialHtml).toContain("Apply deletion");
    expect(onApply).not.toHaveBeenCalled();

    testState.reviewButtonOnClick?.();
    expect(onApply).toHaveBeenCalledWith(false);
  });
});
