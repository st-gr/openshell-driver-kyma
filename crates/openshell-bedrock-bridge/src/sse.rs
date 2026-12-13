//! Server-sent events as Anthropic's SDK reads them.
//!
//! SAP AI Core streams a Bedrock answer as `data:` lines only; Anthropic's
//! API also names each event (`event: message_start`). The SDK that Claude
//! Code uses reads named events only, so an unnamed stream looks empty to it
//! and it retries without streaming. `EventNamer` gives each unnamed frame
//! the name its JSON `type` carries and leaves every other frame as it is.

use serde_json::Value;

/// Re-frames a byte stream frame by frame. Bytes of an unfinished frame wait
/// in the buffer for the next chunk, so frames split across chunks come out
/// whole.
#[derive(Default)]
pub struct EventNamer {
    buf: Vec<u8>,
}

impl EventNamer {
    /// Takes the next chunk and returns every frame it completes.
    pub fn push(&mut self, chunk: &[u8]) -> Vec<u8> {
        self.buf.extend_from_slice(chunk);
        let mut out = Vec::new();
        while let Some(end) = frame_end(&self.buf) {
            let frame: Vec<u8> = self.buf.drain(..end).collect();
            out.extend(named(&frame));
        }
        out
    }

    /// Returns what is left at the end of the stream: a last frame without
    /// its blank line.
    pub fn finish(&mut self) -> Vec<u8> {
        let rest = std::mem::take(&mut self.buf);
        if rest.is_empty() {
            rest
        } else {
            named(&rest)
        }
    }
}

/// The index just past the blank line that ends the first frame, if one has.
fn frame_end(buf: &[u8]) -> Option<usize> {
    let find = |needle: &[u8]| buf.windows(needle.len()).position(|w| w == needle);
    let lf = find(b"\n\n").map(|i| i + 2);
    let crlf = find(b"\r\n\r\n").map(|i| i + 4);
    match (lf, crlf) {
        (Some(a), Some(b)) => Some(a.min(b)),
        (a, b) => a.or(b),
    }
}

/// The frame with `event: <type>` in front, or unchanged when it is already
/// named or its data has no plain `type` to name it by.
fn named(frame: &[u8]) -> Vec<u8> {
    let Ok(text) = std::str::from_utf8(frame) else {
        return frame.to_vec();
    };
    let mut data = String::new();
    for line in text.lines() {
        if line.starts_with("event:") {
            return frame.to_vec();
        }
        if let Some(value) = line.strip_prefix("data:") {
            if !data.is_empty() {
                data.push('\n');
            }
            data.push_str(value.strip_prefix(' ').unwrap_or(value));
        }
    }
    let kind = serde_json::from_str::<Value>(&data)
        .ok()
        .and_then(|v| v.get("type")?.as_str().map(str::to_owned));
    match kind {
        Some(kind)
            if !kind.is_empty()
                && kind
                    .bytes()
                    .all(|b| b.is_ascii_alphanumeric() || matches!(b, b'_' | b'.' | b'-')) =>
        {
            let newline = if text.contains("\r\n") { "\r\n" } else { "\n" };
            let mut out = format!("event: {kind}{newline}").into_bytes();
            out.extend_from_slice(frame);
            out
        }
        _ => frame.to_vec(),
    }
}

#[cfg(test)]
mod tests {
    use super::EventNamer;

    fn run(chunks: &[&[u8]]) -> String {
        let mut namer = EventNamer::default();
        let mut out = Vec::new();
        for chunk in chunks {
            out.extend(namer.push(chunk));
        }
        out.extend(namer.finish());
        String::from_utf8(out).unwrap()
    }

    #[test]
    fn names_a_data_only_frame_after_its_type() {
        let out = run(&[b"data: {\"type\":\"message_start\",\"message\":{}}\n\n"]);
        assert_eq!(
            out,
            "event: message_start\ndata: {\"type\":\"message_start\",\"message\":{}}\n\n"
        );
    }

    #[test]
    fn leaves_a_frame_that_already_has_an_event_name() {
        let frame = "event: ping\ndata: {\"type\":\"ping\"}\n\n";
        assert_eq!(run(&[frame.as_bytes()]), frame);
    }

    #[test]
    fn a_frame_split_across_chunks_comes_out_whole_and_named() {
        let whole = b"data: {\"type\":\"content_block_delta\",\"delta\":{\"text\":\"Hi\"}}\n\ndata: {\"type\":\"message_stop\"}\n\n";
        let bytewise: Vec<&[u8]> = whole.chunks(1).collect();
        let expected = "event: content_block_delta\ndata: {\"type\":\"content_block_delta\",\"delta\":{\"text\":\"Hi\"}}\n\n\
                        event: message_stop\ndata: {\"type\":\"message_stop\"}\n\n";
        assert_eq!(run(&bytewise), expected);
        assert_eq!(run(&[&whole[..]]), expected);
    }

    #[test]
    fn a_last_frame_without_its_blank_line_is_named_on_finish() {
        assert_eq!(
            run(&[b"data: {\"type\":\"message_stop\"}\n"]),
            "event: message_stop\ndata: {\"type\":\"message_stop\"}\n"
        );
    }

    #[test]
    fn crlf_frames_are_named_too() {
        assert_eq!(
            run(&[b"data: {\"type\":\"message_stop\"}\r\n\r\n"]),
            "event: message_stop\r\ndata: {\"type\":\"message_stop\"}\r\n\r\n"
        );
    }

    #[test]
    fn frames_without_a_usable_type_pass_unchanged() {
        for frame in [
            "data: not json\n\n",
            "data: {\"no_type\":1}\n\n",
            "data: {\"type\":\"bad\\nname\"}\n\n",
            ": comment\n\n",
        ] {
            assert_eq!(run(&[frame.as_bytes()]), frame, "{frame:?}");
        }
    }
}
