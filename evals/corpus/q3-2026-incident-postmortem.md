# Postmortem: Fleet Telemetry Outage, 14 August 2026

Larkspur Robotics (fictional). Status: final. Author: Platform Reliability team.

## Summary

On 14 August 2026, the fleet telemetry service was unavailable for 3 hours and 12 minutes, from 09:41 to 12:53 IST. During the outage, 1,240 customer drones could not upload flight logs, and the live map in the Larkspur Pilot app showed stale positions. No flight safety features were affected, because Return-to-Home runs on the drone itself.

## Root Cause

A configuration change to the message broker reduced the maximum connection pool from 2,000 to 200. The change was meant for the staging environment but was applied to production because both environments shared a single configuration file. When morning traffic increased, new drone connections were rejected and the ingestion workers entered a crash loop.

## Detection

The on-call engineer was paged at 09:58, 17 minutes after the outage began, by an alert on the rate of failed uploads. A customer had already reported the issue on the support portal at 09:50.

## Resolution

At 12:20 the team identified the connection pool setting. The value was restored to 2,000 and the ingestion workers were restarted. Backlogged flight logs, about 38,000 files, were fully processed by 15:30. No data was lost.

## Impact

Approximately 9 percent of active customers were affected. Two enterprise customers received service credits under their SLA, which promises 99.9 percent monthly availability for telemetry.

## Action Items

1. Split staging and production configuration into separate repositories. Owner: Priya Raman. Due 30 September 2026. Status: done.
2. Add a validation check that blocks connection pool values below 1,000 in production. Owner: Daniel Okafor. Due 15 September 2026. Status: done.
3. Lower the failed-upload alert threshold so that on-call is paged within 5 minutes. Owner: Mei Lin. Due 31 August 2026. Status: done.
4. Run a game day exercise simulating broker failure. Owner: Arjun Mehta. Due 31 October 2026. Status: in progress.

## Lessons Learned

Shared configuration between environments was the main risk. Detection depended on a single alert that fired too slowly. Clear ownership of each action item helped the team close three of four items before their due dates.
