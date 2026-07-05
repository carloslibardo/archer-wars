import { STATS_BASE_URL, STATS_SHARED_SECRET } from "./statsConfig";

/**
 * Fire a JSON POST to the stats backend. Fail-open by contract (design spec
 * §"Error handling"): every failure path calls onDone(undefined) exactly
 * once — timeout, non-200, empty body, JSON parse error, or no URL
 * configured. One retry on failure, then give up with a warning print.
 */
export function postJson(
    path: string,
    body: unknown,
    onDone: (result: unknown | undefined) => void,
): void {
    if (STATS_BASE_URL === "") {
        onDone(undefined);
        return;
    }
    send(path, json.encode(body), 1, onDone);
}

function send(
    path: string,
    payload: string,
    attemptsLeft: number,
    onDone: (result: unknown | undefined) => void,
): void {
    const request = CreateHTTPRequestScriptVM("POST", STATS_BASE_URL + path);
    request.SetHTTPRequestHeaderValue("Content-Type", "application/json");
    request.SetHTTPRequestHeaderValue("X-AW-Secret", STATS_SHARED_SECRET);
    request.SetHTTPRequestRawPostBody("application/json", payload);
    request.SetHTTPRequestNetworkActivityTimeout(10);
    request.Send(response => {
        // Body is declared `string` but can be nil at runtime — widen the type
        // so the guard survives strict null checks.
        const responseBody: string | undefined = response.Body;
        if (response.StatusCode === 200 && responseBody !== undefined && responseBody !== "") {
            // dkjson-style decode: never throws, returns undefined on bad JSON.
            const [parsed] = json.decode(responseBody);
            if (parsed !== undefined) {
                onDone(parsed);
                return;
            }
        }
        if (attemptsLeft > 0) {
            send(path, payload, attemptsLeft - 1, onDone);
            return;
        }
        print(`[Progression] WARN backend ${path} failed (status ${response.StatusCode}) — fail-open`);
        onDone(undefined);
    });
}
