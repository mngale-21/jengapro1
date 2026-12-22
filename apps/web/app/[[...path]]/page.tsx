import { Suspense } from "react";
import Workspace from "../Workspace";

export default function Page() {
  return (
    <Suspense
      fallback={
        <div role="status" className="boot">
          JengaPro
        </div>
      }
    >
      <Workspace />
    </Suspense>
  );
}
