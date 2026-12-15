import Link from "next/link";
import type { ComponentProps } from "react";
import { buttonClass } from "./button";

export function ButtonLink({ variant, size, className, ...props }: ComponentProps<typeof Link> & Parameters<typeof buttonClass>[0]) {
  return <Link {...props} className={buttonClass({ variant, size, className })} />;
}
