//! Local IPC terminal commands — replaces WebSocket for local frontend communication.
//!
//! Uses a raw-bytes `tauri::ipc::Channel` for downstream (server → frontend) and
//! `invoke` for upstream (frontend → server). Messages use the same binary
//! frame format `[MsgType: u8][Payload]` as WebSocket for protocol compatibility.

use std::sync::Arc;
use tauri::State;

use crate::server::protocol;
use crate::server::session::client::Client;
use crate::server::session::state::ClientRole;
use crate::server::ServerState;

/// Error returned to the frontend when its IPC connection is no longer the
/// session's current one (e.g. the reaper dropped it after a heartbeat gap
/// while the window's timers were throttled). The frontend reconnects on it;
/// keep the string in sync with `IPC_CLIENT_STALE` in `terminal-transport.ts`.
pub(crate) const IPC_CLIENT_STALE: &str = "ipc-client-stale";

fn require_current_connection(
    session: &crate::server::session::Session,
    client_id: &str,
    conn_gen: u64,
) -> Result<crate::server::session::access::DispatchAuthority, String> {
    session
        .current_client_connection(client_id, conn_gen)
        .ok_or_else(|| IPC_CLIENT_STALE.to_string())
}

/// Connect to a session via local IPC. Creates an IPC client backed by a
/// Tauri Channel for downstream output. Returns hello info JSON.
#[tauri::command]
pub async fn ipc_connect_session(
    state: State<'_, Arc<ServerState>>,
    session_id: String,
    client_id: Option<String>,
    on_output: tauri::ipc::Channel,
) -> Result<String, String> {
    let session = state
        .session_manager
        .get(&session_id)
        .ok_or_else(|| "session not found".to_string())?;

    let (id, client, conn_gen) = if let Some(id) = client_id {
        let (client, conn_gen) = session.reconnect_ipc_client(&id, on_output)?;
        (id, client, conn_gen)
    } else {
        let id = uuid::Uuid::new_v4().to_string();
        let client = Arc::new(Client::new_ipc(
            id.clone(),
            "ipc://local".to_string(),
            ClientRole::Viewer,
            on_output,
        ));
        session.add_client(client.clone())?;
        let conn_gen = client.conn_gen();
        (id, client, conn_gen)
    };

    // Determine actual role after add_client (may have been promoted to Master)
    let actual_role = if session.master() == id {
        "master"
    } else {
        client.role.as_str()
    };
    let cols = *session.last_cols.lock().unwrap();
    let rows = *session.last_rows.lock().unwrap();

    // Send Hello via Channel
    let hello = protocol::encode_hello(&id, actual_role, 1, cols, rows, conn_gen);
    if !session.send_to_client_generation(&id, conn_gen, hello) {
        session.remove_client(&id, conn_gen);
        return Err("IPC terminal output channel closed during hello".to_string());
    }

    // Send role change
    let role_byte = if session.master() == id {
        ClientRole::Master as u8
    } else {
        client.role as u8
    };
    if !session.send_to_client_generation(&id, conn_gen, protocol::encode_role_change(role_byte)) {
        session.remove_client(&id, conn_gen);
        return Err("IPC terminal output channel closed during role setup".to_string());
    }

    // 回放 PTY 环形缓冲。
    session.flush_ring_buffer(&client, conn_gen);
    if session.current_client_connection(&id, conn_gen).is_none() {
        session.remove_client(&id, conn_gen);
        return Err("IPC terminal output channel closed during replay".to_string());
    }

    eprintln!(
        "[ipc] connected client={} session={} role={}",
        id, session_id, actual_role
    );

    Ok(serde_json::json!({
        "client_id": id,
        "role": actual_role,
        "cols": cols,
        "rows": rows,
        "conn_gen": conn_gen,
    })
    .to_string())
}

/// Disconnect a local IPC client from a session.
#[tauri::command]
pub async fn ipc_disconnect_session(
    state: State<'_, Arc<ServerState>>,
    session_id: String,
    client_id: String,
    conn_gen: u64,
) -> Result<(), String> {
    if let Some(session) = state.session_manager.get(&session_id) {
        session.remove_client(&client_id, conn_gen);
    }
    Ok(())
}

fn frame_header(request: &tauri::ipc::Request<'_>, key: &str) -> Result<String, String> {
    request
        .headers()
        .get(key)
        .and_then(|v| v.to_str().ok())
        .and_then(|v| urlencoding::decode(v).ok())
        .filter(|v| !v.is_empty())
        .map(|v| v.into_owned())
        .ok_or_else(|| format!("missing or invalid {key}"))
}

fn raw_frame<'a>(
    request: &'a tauri::ipc::Request<'_>,
) -> Result<(String, String, u64, u8, &'a [u8]), String> {
    let tauri::ipc::InvokeBody::Raw(bytes) = request.body() else {
        return Err("expected binary terminal frame".into());
    };
    let (&kind, payload) = bytes.split_first().ok_or("empty terminal frame")?;
    Ok((
        frame_header(request, "x-session-id")?,
        frame_header(request, "x-client-id")?,
        frame_header(request, "x-conn-gen")?
            .parse()
            .map_err(|_| "invalid connection generation")?,
        kind,
        payload,
    ))
}

/// Send terminal input data to a session.
#[tauri::command]
pub async fn ipc_session_input(
    state: State<'_, Arc<ServerState>>,
    request: tauri::ipc::Request<'_>,
) -> Result<(), String> {
    let (session_id, client_id, conn_gen, msg_type, payload) = raw_frame(&request)?;
    if msg_type != crate::server::protocol::MSG_INPUT {
        return Err("invalid input frame".into());
    }
    let data = payload.to_vec();
    let session = state
        .session_manager
        .get(&session_id)
        .ok_or("session not found")?;
    let authority = require_current_connection(&session, &client_id, conn_gen)?;
    if !session.handle_authorized_input(&authority, &data).await {
        return Err("terminal input unavailable".into());
    }
    Ok(())
}

/// Resize the terminal for a session.
#[tauri::command]
pub async fn ipc_session_resize(
    state: State<'_, Arc<ServerState>>,
    session_id: String,
    client_id: String,
    conn_gen: u64,
    cols: u16,
    rows: u16,
) -> Result<(), String> {
    let session = state
        .session_manager
        .get(&session_id)
        .ok_or("session not found")?;
    let authority = require_current_connection(&session, &client_id, conn_gen)?;
    session.handle_authorized_resize(&authority, cols, rows);
    Ok(())
}

/// Acknowledge xterm parser consumption, including initial replay frames.
#[tauri::command]
pub async fn ipc_session_output_ack(
    state: State<'_, Arc<ServerState>>,
    session_id: String,
    client_id: String,
    conn_gen: u64,
    total: u64,
) -> Result<(), String> {
    let session = state
        .session_manager
        .get(&session_id)
        .ok_or("session not found")?;
    if !session.ack_output(&client_id, conn_gen, total) {
        return Err(IPC_CLIENT_STALE.into());
    }
    Ok(())
}

/// Ping a session (measures SSH RTT if applicable).
#[tauri::command]
pub async fn ipc_session_ping(
    state: State<'_, Arc<ServerState>>,
    session_id: String,
    client_id: String,
    conn_gen: u64,
) -> Result<(), String> {
    let session = state
        .session_manager
        .get(&session_id)
        .ok_or("session not found")?;
    require_current_connection(&session, &client_id, conn_gen)?;
    // Reuse the ping handler from dispatch
    crate::server::dispatch::dispatch_message(
        &session,
        &client_id,
        conn_gen,
        protocol::MSG_PING,
        &[],
        &state,
    )
    .await;
    Ok(())
}

/// Send a control/file message to a session.
/// Used for low-frequency messages: encoding, nudge, master control, file ops, etc.
#[tauri::command]
pub async fn ipc_session_control(
    state: State<'_, Arc<ServerState>>,
    request: tauri::ipc::Request<'_>,
) -> Result<(), String> {
    let (session_id, client_id, conn_gen, msg_type, payload) = raw_frame(&request)?;
    let session = state
        .session_manager
        .get(&session_id)
        .ok_or("session not found")?;
    require_current_connection(&session, &client_id, conn_gen)?;
    crate::server::dispatch::dispatch_message(
        &session, &client_id, conn_gen, msg_type, payload, &state,
    )
    .await;
    Ok(())
}
