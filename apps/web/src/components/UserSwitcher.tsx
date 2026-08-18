"use client";

import { DEV_USERS, useActingUser } from "@/lib/session";
import { trpc } from "@/lib/trpc";

export function UserSwitcher() {
  const { user, setUser } = useActingUser();
  const utils = trpc.useUtils();

  return (
    <div className="user-switcher">
      <label htmlFor="acting-as-user">
        Acting as
        <select
          id="acting-as-user"
          onChange={(event) => {
            setUser(event.target.value);
            void utils.invalidate();
          }}
          value={user.id}
        >
          {DEV_USERS.map((candidate) => (
            <option key={candidate.id} value={candidate.id}>
              {candidate.name} ({candidate.role})
            </option>
          ))}
        </select>
      </label>
    </div>
  );
}
