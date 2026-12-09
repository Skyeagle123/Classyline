import React, { createContext, useContext, useEffect, useState } from "react";
import { api } from "./api.js";
import { DEFAULT_APPEARANCE } from "../shared/storefront-appearance.js";
const AppearanceContext = createContext({
  appearance: DEFAULT_APPEARANCE,
  setAppearance: () => {},
});
export const useAppearance = () => useContext(AppearanceContext);
export function AppearanceProvider({ children }) {
  // Do not flash the default snow before the saved choice arrives.
  const [appearance, setAppearance] = useState(() => ({
    ...DEFAULT_APPEARANCE,
    weather: "none",
    bird_enabled: false,
    bee_mascots_enabled: false,
  }));
  useEffect(() => {
    const controller = new AbortController();
    api("/storefront-appearance", { signal: controller.signal })
      .then((data) => {
        if (!controller.signal.aborted)
          setAppearance((current) =>
            data.revision >= current.revision ? data : current,
          );
      })
      .catch(() => {});
    return () => controller.abort();
  }, []);
  return (
    <AppearanceContext.Provider value={{ appearance, setAppearance }}>
      {children}
    </AppearanceContext.Provider>
  );
}
