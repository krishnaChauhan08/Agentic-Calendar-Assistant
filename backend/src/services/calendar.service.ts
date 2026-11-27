import { google } from "googleapis";
import { randomUUID } from "node:crypto";
import { getCalendarAccessToken } from "./token.service.js";

// for correction in timezone

const TIME_ZONE = "Asia/Kolkata";
const IST_OFFSET = "+05:30";

// Require timestamps to contain the IST offset.
// This prevents accidentally treating 10:00 AM UTC as 10:00 AM IST.
function validateISTDateTime(value: string, fieldName: string) {
  if (!value.endsWith(IST_OFFSET)) {
    throw new Error(
      `${fieldName} must be an ISO-8601 timestamp with the IST offset (+05:30). Received: ${value}`,
    );
  }

  if (Number.isNaN(Date.parse(value))) {
    throw new Error(`Invalid ${fieldName}: ${value}`);
  }

  return value;
}

// Get the current date in Asia/Kolkata, independent of server timezone.
function getISTDate() {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: TIME_ZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(new Date());

  const get = (type: string) =>
    parts.find((part) => part.type === type)?.value ?? "";

  return `${get("year")}-${get("month")}-${get("day")}`;
}

// Convert an API timestamp into an ISO date-time string in IST.
function toISTDateTime(value?: string | null) {
  if (!value) return null;

  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;

  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: TIME_ZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hourCycle: "h23",
  }).formatToParts(date);

  const get = (type: string) =>
    parts.find((part) => part.type === type)?.value ?? "";

  return `${get("year")}-${get("month")}-${get("day")}T${get("hour")}:${get("minute")}:${get("second")}${IST_OFFSET}`;
}

function calendarClient(accessToken: string) {
  const auth = new google.auth.OAuth2();

  auth.setCredentials({
    access_token: accessToken,
  });

  return google.calendar({
    version: "v3",
    auth,
  });
}

async function calendarForUser(authUserId: string) {
  const accessToken = await getCalendarAccessToken(authUserId);

  return calendarClient(accessToken);
}

function formatEvent(event: {
  id?: string | null;
  summary?: string | null;
  description?: string | null;
  location?: string | null;
  start?: { dateTime?: string | null; date?: string | null } | null;
  end?: { dateTime?: string | null; date?: string | null } | null;
  htmlLink?: string | null;
  hangoutLink?: string | null;
  attendees?: Array<{
    email?: string | null;
    displayName?: string | null;
  }> | null;
}) {
  return {
    id: event.id,
    title: event.summary ?? "(no title)",
    description: event.description?.trim() || null,
    location: event.location?.trim() || null,
    // start: event.start?.dateTime ?? event.start?.date ?? null,
    // end: event.end?.dateTime ?? event.end?.date ?? null,

    start: event.start?.dateTime
      ? toISTDateTime(event.start.dateTime)
      : (event.start?.date ?? null),
    end: event.end?.dateTime
      ? toISTDateTime(event.end.dateTime)
      : (event.end?.date ?? null),

    htmlLink: event.htmlLink ?? null,
    meetLink: event.hangoutLink ?? null,
    attendees: (event.attendees ?? [])
      .map((person) => person.email || person.displayName)
      .filter((value): value is string => Boolean(value)),
  };
}

export async function listUpcomingMeetings(input: {
  authUserId: string;
  maxResults?: number;
  todayOnly?: boolean;
}) {
  const calendar = await calendarForUser(input.authUserId);

  let timeMin = new Date().toISOString();
  let timeMax: string | undefined;

  if (input.todayOnly) {
    const today = getISTDate();

    const tomorrowDate = new Date(`${today}T00:00:00${IST_OFFSET}`);
    tomorrowDate.setUTCDate(tomorrowDate.getUTCDate() + 1);

    const tomorrow = toISTDateTime(tomorrowDate.toISOString());

    timeMin = `${today}T00:00:00${IST_OFFSET}`;
    timeMax = tomorrow!;
  }

  const response = await calendar.events.list({
    calendarId: "primary",
    timeMin,
    timeMax,
    maxResults: input.maxResults ?? 10,
    singleEvents: true,
    orderBy: "startTime",
  });

  return (response.data.items ?? []).map(formatEvent);
}

export async function createMeeting(input: {
  authUserId: string;
  title: string;
  startIso: string;
  endIso: string;
  attendeeEmails?: string[];
  description?: string;
  addGoogleMeet?: boolean;
}) {
  const calendar = await calendarForUser(input.authUserId);

  // enabling this one by default
  const withMeet = input.addGoogleMeet !== false;

  // for time zone correction
  const startIso = validateISTDateTime(input.startIso, "startIso");
  const endIso = validateISTDateTime(input.endIso, "endIso");

  const response = await calendar.events.insert({
    calendarId: "primary",
    sendUpdates: "all",
    conferenceDataVersion: withMeet ? 1 : undefined,
    requestBody: {
      summary: input.title,
      description: input.description,
      start: {
        dateTime: startIso,
        timeZone: TIME_ZONE,
      },
      end: {
        dateTime: endIso,
        timeZone: TIME_ZONE,
      },
      attendees: (input.attendeeEmails ?? []).map((email) => ({ email })),
      conferenceData: withMeet
        ? {
            createRequest: {
              requestId: randomUUID(),
              conferenceSolutionKey: {
                type: "hangoutsMeet",
              },
            },
          }
        : undefined,
    },
  });

  return {
    ...formatEvent(response.data),
    inviteEmailsSent: (input.attendeeEmails ?? []).length > 0,
    googleMeetAdded: withMeet,
  };
}

export async function cancelMeeting(input: {
  authUserId: string;
  eventId: string;
}) {
  const calendar = await calendarForUser(input.authUserId);

  await calendar.events.delete({
    calendarId: "primary",
    eventId: input.eventId,
    sendUpdates: "all",
  });

  return {
    cancelled: true,
    eventId: input.eventId,
  };
}

// export async function rescheduleMeeting(input: {
//   authUserId: string;
//   eventId: string;
//   startIso: string;
//   endIso: string;
// }) {
//   const calendar = await calendarForUser(input.authUserId);

//   const response = await calendar.events.patch({
//     calendarId: "primary",
//     eventId: input.eventId,
//     sendUpdates: "all",
//     requestBody: {
//       start: {
//         dateTime: input.startIso,
//       },
//       end: {
//         dateTime: input.endIso,
//       },
//     },
//   });

//   return formatEvent(response.data);
// }

export async function rescheduleMeeting(input: {
  authUserId: string;
  eventId: string;
  startIso: string;
  endIso: string;
  title?: string;
}) {
  const calendar = await calendarForUser(input.authUserId);

  const startIso = validateISTDateTime(input.startIso, "startIso");
  const endIso = validateISTDateTime(input.endIso, "endIso");

  const response = await calendar.events.patch({
    calendarId: "primary",
    eventId: input.eventId,
    sendUpdates: "all",
    requestBody: {
      ...(input.title?.trim() ? { summary: input.title.trim() } : {}),
      start: {
        dateTime: startIso,
        timeZone: TIME_ZONE,
      },
      end: {
        dateTime: endIso,
        timeZone: TIME_ZONE,
      },
    },
  });

  return formatEvent(response.data);
}

export async function checkCalendarBusy(input: {
  authUserId: string;
  startIso: string;
  endIso: string;
}) {
  const calendar = await calendarForUser(input.authUserId);

  const response = await calendar.freebusy.query({
    requestBody: {
      timeMin: input.startIso,
      timeMax: input.endIso,
      items: [
        {
          id: "primary",
        },
      ],
    },
  });

  const busy = response.data?.calendars?.primary?.busy ?? [];

  return {
    busy: busy.map((item) => ({
      start: item.start ?? null,
      end: item.end ?? null,
    })),
  };
}
