"use client";

import { createContext, useContext, useEffect, useState, type ReactNode } from "react";

export interface DevUser {
  id: string;
  name: string;
  role: "UNDERWRITER" | "SUPPORT";
}

/**
 * Mirrors the seeded users in packages/db/prisma/seed.ts. There is no real
 * sign-in in this exercise (the API trusts x-user-id/x-user-role headers
 * outright); this switcher exists only so the multi-underwriter confirmation
 * rule can be exercised from the browser instead of by hand-crafting requests.
 */
const DEFAULT_USER: DevUser = {
  id: "user-underwriter-1",
  name: "Ada Underwriter",
  role: "UNDERWRITER",
};

export const DEV_USERS: DevUser[] = [
  DEFAULT_USER,
  { id: "user-underwriter-2", name: "Grace Underwriter", role: "UNDERWRITER" },
  { id: "user-support-1", name: "Sam Support", role: "SUPPORT" },
];

const STORAGE_KEY = "loan-review.actingAsUserId";

/**
 * httpBatchLink builds its headers outside of React, so the trpc client reads
 * the acting user from this ref rather than from context/props.
 */
const currentActingUserRef: { current: DevUser } = { current: DEFAULT_USER };

export function getActingUser(): DevUser {
  return currentActingUserRef.current;
}

const ActingUserContext = createContext<{
  user: DevUser;
  setUser: (id: string) => void;
} | null>(null);

export function ActingUserProvider({ children }: { children: ReactNode }) {
  const [user, setUserState] = useState<DevUser>(DEFAULT_USER);

  useEffect(() => {
    const storedId = window.localStorage.getItem(STORAGE_KEY);
    const stored = DEV_USERS.find((candidate) => candidate.id === storedId);
    if (stored) {
      setUserState(stored);
    }
  }, []);

  useEffect(() => {
    currentActingUserRef.current = user;
  }, [user]);

  function setUser(id: string) {
    const next = DEV_USERS.find((candidate) => candidate.id === id);
    if (!next) return;
    setUserState(next);
    window.localStorage.setItem(STORAGE_KEY, id);
  }

  return (
    <ActingUserContext.Provider value={{ user, setUser }}>{children}</ActingUserContext.Provider>
  );
}

export function useActingUser() {
  const context = useContext(ActingUserContext);
  if (!context) {
    throw new Error("useActingUser must be used within an ActingUserProvider");
  }
  return context;
}
