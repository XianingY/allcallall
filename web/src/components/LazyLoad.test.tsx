import { useState } from "react";
import { describe, expect, it } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";

import { LazyLoad } from "./LazyLoad";

describe("LazyLoad", () => {
  it("keeps the mounted lazy component alive across parent re-renders", async () => {
    let mountCount = 0;

    function InnerCounter() {
      const [count, setCount] = useState(() => {
        mountCount += 1;
        return 0;
      });
      return (
        <button type="button" onClick={() => setCount((value) => value + 1)}>
          inner-count:{count}
        </button>
      );
    }

    const loader = () => Promise.resolve({ default: InnerCounter });

    function Host() {
      const [parentTicks, setParentTicks] = useState(0);
      return (
        <div>
          <button type="button" onClick={() => setParentTicks((value) => value + 1)}>
            parent-ticks:{parentTicks}
          </button>
          <LazyLoad loader={loader} fallback={<div>loading</div>} />
        </div>
      );
    }

    render(<Host />);

    const innerButton = await screen.findByRole("button", { name: "inner-count:0" });
    fireEvent.click(innerButton);
    expect(screen.getByRole("button", { name: "inner-count:1" })).toBeInTheDocument();

    // Triggering parent re-renders must NOT recreate React.lazy() or remount the child.
    fireEvent.click(screen.getByRole("button", { name: "parent-ticks:0" }));
    fireEvent.click(screen.getByRole("button", { name: "parent-ticks:1" }));

    expect(screen.getByRole("button", { name: "inner-count:1" })).toBeInTheDocument();
    expect(mountCount).toBe(1);
  });
});
