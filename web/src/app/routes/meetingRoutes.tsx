import { lazy } from "react";
import { Route } from "react-router-dom";

import { ProtectedRoute } from "@/auth/ProtectedRoute";
import { LazyLoad } from "@/components/LazyLoad";
import { PageLoading } from "@/components/PageState";

const MeetingPreflightPage = lazy(() =>
  import("@/pages/meetings/MeetingPreflightPage").then((module) => ({ default: module.MeetingPreflightPage }))
);
const MeetingRoomPage = lazy(() =>
  import("@/pages/meetings/MeetingRoomPage").then((module) => ({ default: module.MeetingRoomPage }))
);

export function meetingRoutes() {
  return (
    <Route element={<ProtectedRoute />}>
      <Route
        path="/meetings/:roomId/preflight"
        element={<LazyLoad component={MeetingPreflightPage} fallback={<PageLoading />} />}
      />
      <Route
        path="/meetings/:roomId"
        element={<LazyLoad component={MeetingRoomPage} fallback={<PageLoading />} />}
      />
    </Route>
  );
}
