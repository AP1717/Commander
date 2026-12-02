const SUPABASE_URL = 'https://suzmedivpzwgecbhgbks.supabase.co';
const SUPABASE_KEY = 'sb_publishable_EU98MMH1xKJ2CVgFaH8iag_qJPYPDXr';
const db = supabase.createClient(SUPABASE_URL, SUPABASE_KEY);

let allPlayers = [];
let allDecks = [];

async function init() {
	const { data: players } = await db.from('players').select('*').order('name');
	const { data: decks } = await db.from('decks').select('*').eq('is_active', true).order('commander');
	allPlayers = players || [];
	allDecks = decks || [];

	buildSeatInputs();
	refreshDashboard();
}

function refreshDashboard() {
	loadActiveGames();
	loadStats();
}

function buildSeatInputs() {
	const container = document.getElementById('seats-container');
	container.innerHTML = '';

	for (let seat = 1; seat <= 4; seat++) {
		const row = document.createElement('div');
		row.className = 'seat-row';
		row.innerHTML = `
			<strong>Seat ${seat}:</strong>
			<select class="player-select" data-seat="${seat}">
				<option value="">-- Empty Seat --</option>
				${allPlayers.map(p => `<option value="${p.id}">${p.name}</option>`).join('')}
			</select>
			<select class="deck-select" data-seat="${seat}" disabled>
				<option value="">-- Select Player First --</option>
			</select>
		`;
		container.appendChild(row);
	}

	document.querySelectorAll('.player-select').forEach(select => {
		select.addEventListener('change', (e) => {
			const seat = e.target.dataset.seat;
			const playerId = e.target.value;
			const deckSelect = document.querySelector(`.deck-select[data-seat="${seat}"]`);
			
			const playerDecks = allDecks.filter(d => d.player_id === playerId);
			deckSelect.innerHTML = `<option value="">-- Choose Commander --</option>` +
				playerDecks.map(d => `<option value="${d.id}">${d.commander}</option>`).join('');
			deckSelect.disabled = !playerId;
		});
	});
}

// SUBMIT 1: Start Game & Lock in Turn Order
document.getElementById('start-game-form').addEventListener('submit', async (e) => {
	e.preventDefault();
	const year = parseInt(document.getElementById('year').value);
	const seatsToInsert = [];

	for (let seat = 1; seat <= 4; seat++) {
		const playerId = document.querySelector(`.player-select[data-seat="${seat}"]`).value;
		const deckId = document.querySelector(`.deck-select[data-seat="${seat}"]`).value;
		if (playerId && deckId) {
			seatsToInsert.push({
				player_id: playerId,
				deck_id: deckId,
				seat_order: seat,
				is_winner: false
			});
		}
	}

	if (seatsToInsert.length < 3) return alert('Select at least 3 players and commanders.');

	// Insert game with status = 'in_progress'
	const { data: game, error: gameErr } = await db
		.from('games')
		.insert([{ year, status: 'in_progress' }])
		.select()
		.single();

	if (gameErr) return alert('Error starting game: ' + gameErr.message);

	const rows = seatsToInsert.map(s => ({ ...s, game_id: game.id }));
	const { error: seatErr } = await db.from('game_seats').insert(rows);
	if (seatErr) return alert('Error saving seats: ' + seatErr.message);

	e.target.reset();
	buildSeatInputs();
	refreshDashboard();
});

// Load any 'in_progress' games so anyone can finish them
async function loadActiveGames() {
	const { data: activeGames } = await db
		.from('games')
		.select(`
			id, game_number, year,
			game_seats ( id, seat_order, players(name), decks(commander) )
		`)
		.eq('status', 'in_progress')
		.order('created_at', { ascending: false });

	const container = document.getElementById('active-games-container');
	if (!activeGames || activeGames.length === 0) {
		container.innerHTML = '';
		return;
	}

	container.innerHTML = activeGames.map(game => {
		const sortedSeats = game.game_seats.sort((a, b) => a.seat_order - b.seat_order);
		return `
			<div class="card active-game">
				<h3>Game #${game.game_number} In Progress (${game.year})</h3>
				${sortedSeats.map(s => `
					<div class="seat-row">
						<span><strong>Seat ${s.seat_order}:</strong> ${s.players.name} (${s.decks.commander})</span>
						<button onclick="recordWinner('${game.id}', '${s.id}')">🏆 ${s.players.name} Won</button>
					</div>
				`).join('')}
				<button onclick="cancelGame('${game.id}')" style="margin-top: 10px; color: #c92a2a;">Cancel / Delete Game</button>
			</div>
		`;
	}).join('');
}

// SUBMIT 2: Record Winner & Complete the Game
async function recordWinner(gameId, winningSeatId) {
	// 1. Mark the winning seat
	const { error: seatErr } = await db
		.from('game_seats')
		.update({ is_winner: true })
		.eq('id', winningSeatId);

	if (seatErr) return alert('Error updating winner: ' + seatErr.message);

	// 2. Mark the game as 'completed' so it appears in stats
	const { error: gameErr } = await db
		.from('games')
		.update({ status: 'completed' })
		.eq('id', gameId);

	if (gameErr) return alert('Error completing game: ' + gameErr.message);

	refreshDashboard();
}

// Optional: Delete an abandoned game
async function cancelGame(gameId) {
	if (!confirm('Delete this unfinished game?')) return;
	await db.from('games').delete().eq('id', gameId);
	refreshDashboard();
}

// Load Overall Stats from Completed Games
async function loadStats() {
	const { data: rows } = await db.from('game_stats_view').select('*');
	if (!rows) return;

	const summary = {};
	rows.forEach(r => {
		if (!summary[r.player_name]) summary[r.player_name] = { games: 0, wins: 0 };
		summary[r.player_name].games++;
		if (r.is_winner) summary[r.player_name].wins++;
	});

	const tbody = document.querySelector('#stats-table tbody');
	tbody.innerHTML = Object.entries(summary)
		.sort((a, b) => b[1].wins - a[1].wins)
		.map(([name, s]) => {
			const pct = ((s.wins / s.games) * 100).toFixed(1);
			return `<tr><td>${name}</td><td>${s.games}</td><td>${s.wins}</td><td>${pct}%</td></tr>`;
		}).join('');
}

init();