package app.artsoul.pulse.preview;

import org.json.JSONArray;
import org.json.JSONObject;

import java.util.ArrayDeque;
import java.util.function.LongSupplier;
import static app.artsoul.pulse.preview.ChatPlanProtocol.*;

/** Volatile consent and bounded text context for one login, conversation and model. */
final class ChatPlanConversation implements AutoCloseable {
    static final long DURATION_MS = 600_000L;
    static final int MAX_TURNS = 20;
    private static final int MAX_PAIRS = 3, MAX_CHARS = 16_384;
    private static final class Pair {
        final String question, reply;
        Pair(String question, String reply) { this.question = question; this.reply = reply; }
        int size() { return question.length() + reply.length(); }
    }

    final String model;
    private final String sessionId, conversationId;
    private final LongSupplier elapsed;
    private final long deadline;
    private final ArrayDeque<Pair> history = new ArrayDeque<>();
    private int completed, characters;
    private boolean closed;

    ChatPlanConversation(Session session, String conversationId, String model, LongSupplier elapsed) {
        this.sessionId = session.sessionId;
        this.conversationId = conversationId;
        this.model = model;
        this.elapsed = elapsed;
        deadline = elapsed.getAsLong() + DURATION_MS;
    }

    boolean matches(Session session, String id) {
        return session != null && sessionId.equals(session.sessionId) && conversationId.equals(id);
    }

    synchronized boolean active() {
        if (elapsed.getAsLong() >= deadline) close();
        return !closed;
    }

    // Called on the network queue only after the model is found in the current account's catalog.
    synchronized String body(Session session, String id, String text) throws Exception {
        require(matches(session, id) && session.usable() && active());
        JSONArray input = new JSONArray();
        for (Pair pair : history) {
            input.put(new JSONObject().put("role", "user").put("content", pair.question));
            input.put(new JSONObject().put("role", "assistant").put("content", pair.reply));
        }
        return request(model, text, input);
    }

    // Only the foreground UI may commit a completed, still-current turn.
    synchronized boolean complete(Session session, String id, String text, String reply) {
        if (!matches(session, id) || !session.usable() || !active()) return false;
        if (++completed == MAX_TURNS) {
            close();
            return true;
        }
        Pair pair = new Pair(text, reply);
        history.addLast(pair);
        characters += pair.size();
        while (history.size() > MAX_PAIRS || characters > MAX_CHARS) characters -= history.removeFirst().size();
        return true;
    }

    @Override public synchronized void close() {
        closed = true;
        history.clear();
        characters = 0;
    }
}
