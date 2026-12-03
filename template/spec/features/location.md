---
id: location
title: Location
status:
  ios: n/a
  android: done
  web: n/a
---

# Location

## Summary

On Android, show the device's current latitude and longitude. This is a tester for geeknative-location.

## User stories

- As a developer, I want the Android app to read my location so that I can see the SDK return a latitude and longitude.

## Screens and states

**Location**

- Title: `location.title`.
- A button, `location.show`, starts a foreground permission request and then a current-position read.
- While that read is in progress, `location.finding`.
- On success, `location.latitude` and `location.longitude` with the fix.
- If permission is denied, `location.denied`.
- If no fix is available, `location.unavailable`.

## Behavior and rules

- One tap requests foreground permission, then reads one current position at high accuracy.
- The screen does not track in the background.
- iOS and web do not ship this screen in this release.

## Acceptance criteria

- AC-location-1 (ui): Home's Location entry opens the Location screen.
- AC-location-2 (ui): After a successful read, the screen shows that fix's latitude and longitude.
- AC-location-3: A denied permission shows the denied message and no coordinates.

## Copy

- `home.openLocation`
- `location.title`
- `location.show`
- `location.finding`
- `location.latitude`
- `location.longitude`
- `location.denied`
- `location.unavailable`

## Platform notes

- Android only. iOS and web are n/a: geeknative-location 0.1.0 is exercised here on a device or emulator. Web throws from `apps/web/src/core/location.ts` and does not read browser geolocation.

## Test IDs

- `home.openLocation` (not on iOS, web): opens Location from Home.
- `location.show` (not on iOS, web): starts the read.
- `location.latitude` (not on iOS, web): the latitude value.
- `location.longitude` (not on iOS, web): the longitude value.
- `location.message` (not on iOS, web): the finding, denied, or unavailable message.
