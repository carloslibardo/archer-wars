/** Fail-closed shared-secret check: env unset or empty means NOTHING passes. */
export function isAuthorized(provided: string | null, expected: string | undefined): boolean {
    return !!expected && expected.length > 0 && provided === expected;
}
