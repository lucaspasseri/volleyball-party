import "server-only";
import { cache } from "react";
import { eventSchema } from "./event";
import { queryValue } from "./db";

export const getActiveEvent = cache(async () => {
  const value = await queryValue("select pesca.active_event_configuration() as value");
  return eventSchema.parse(value);
});
