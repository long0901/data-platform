"use client";

import { Dialog, type DialogProps } from "./Dialog";

export interface DrawerProps extends Omit<DialogProps, "size"> {
  side?: "left" | "right";
  width?: "sm" | "md" | "lg";
}

export function Drawer({ side = "right", width = "md", ...props }: DrawerProps) {
  const widthClass = { sm: "max-w-sm", md: "max-w-xl", lg: "max-w-3xl" }[width];
  return (
    <Dialog
      {...props}
      size="2xl"
      placement={side}
      panelClassName={`h-full max-h-none rounded-none border-y-0 ${side === "left" ? "border-l-0" : "border-r-0"} ${widthClass}`}
    />
  );
}
