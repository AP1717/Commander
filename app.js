const SUPABASE_URL = 'https://suzmedivpzwgecbhgbks.supabase.co';
const SUPABASE_KEY = 'sb_publishable_EU98MMH1xKJ2CVgFaH8iag_qJPYPDXr';
const db = supabase.createClient(SUPABASE_URL, SUPABASE_KEY);

let allPlayers = [];
let allDecks = [];

async function init() {
	await fetchRoster();
	buildSeatInputs();
	refreshDashboard();
}

async function fetchRoster() {
	const { data: players } = await db.from('players').select('*').order('name');
	const { data: decks } = await db.from('decks').select('*').eq('is_active', true).order('commander');
	allPlayers = players || [];
	allDecks = decks || [];

	// Populate the "Add New Commander" player dropdown
	const deckPlayerSelect = document.getElementById('deck-player-select');
	deckPlayerSelect.innerHTML = `<option value="">-- Select Player --</option>` +
		allPlayers.map(p => `<option value="${p.id}">${p.name}</option>`).join('');
}

function refreshDashboard() {
	loadActiveGames();
	loadTables();
}

// Toggle "+ Add Player / Commander" panel
document.getElementById('toggle-manage-btn').addEventListener('click', () => {
	document.getElementById('manage-panel').classList.toggle('hidden');
});

// Add New Player
document.getElementById('add-player-form').addEventListener('submit', async (e) => {
	e.preventDefault();
	const nameInput = document.getElementById('new-player-name');
	const name = nameInput.value.trim();
	if (!name) return;

	const { error } = await db.from('players').insert([{ name }]);
	if (error) return alert('Error adding player: ' + error.message);

	nameInput.value = '';
	await fetchRoster();
	buildSeatInputs();
	alert(`Added player: ${name}`);
});

// Add New Commander
document.getElementById('add-deck-form').addEventListener('submit', async (e) => {
	e.preventDefault();
	const playerId = document.getElementById('deck-player-select').value;
	const commanderInput = document.getElementById('new-commander-name');
	const commander = commanderInput.value.trim();
	if (!playerId || !commander) return;

	const { error } = await db.from('decks').insert([{ player_id: playerId, commander }]);
	if (error) return alert('Error adding commander: ' + error.message);

	commanderInput.value = '';
	await fetchRoster();
	buildSeatInputs();
	alert(`Added commander: ${commander}`);
});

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

// SUBMIT 1: Start Game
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

// Load Active Games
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
				<h3 style="margin-top: 0;">Game #${game.game_number} In Progress (${game.year})</h3>
				${sortedSeats.map(s => `
					<div class="seat-row">
						<span><strong>Seat ${s.seat_order}:</strong> ${s.players.name} (${s.decks.commander})</span>
						<button class="primary" onclick="recordWinner('${game.id}', '${s.id}')">🏆 ${s.players.name} Won</button>
					</div>
				`).join('')}
				<button onclick="cancelGame('${game.id}')" style="margin-top: 10px; color: #c92a2a;">Cancel / Delete Game</button>
			</div>
		`;
	}).join('');
}

// SUBMIT 2: Record Winner
async function recordWinner(gameId, winningSeatId) {
	const { error: seatErr } = await db
		.from('game_seats')
		.update({ is_winner: true })
		.eq('id', winningSeatId);

	if (seatErr) return alert('Error updating winner: ' + seatErr.message);

	const { error: gameErr } = await db
		.from('games')
		.update({ status: 'completed' })
		.eq('id', gameId);

	if (gameErr) return alert('Error completing game: ' + gameErr.message);

	refreshDashboard();
}

async function cancelGame(gameId) {
	if (!confirm('Delete this unfinished game?')) return;
	await db.from('games').delete().eq('id', gameId);
	refreshDashboard();
}

function formatPct(wins, games) {
	return games > 0 ? ((wins / games) * 100).toFixed(1) + '%' : '-';
}

let allStatsRows = [];
let activeFilters = {
	year: 'all',
	podSize: 'all'
};

async function loadTables() {
	const { data: rows } = await db.from('game_stats_view').select('*').range(0, 9999);
	allStatsRows = rows || [];

	buildYearFilterButtons();
	applyFiltersAndRender();
}

function buildYearFilterButtons() {
	const container = document.getElementById('year-filters');
	const years = [...new Set(allStatsRows.map(r => r.year))].sort((a, b) => b - a);

	// Reset to 'all' if the currently selected year no longer exists
	if (activeFilters.year !== 'all' && !years.includes(activeFilters.year)) {
		activeFilters.year = 'all';
	}

	const buttons = [
		`<button type="button" class="filter-btn ${activeFilters.year === 'all' ? 'active' : ''}" data-year="all">All Time</button>`,
		...years.map(y => `<button type="button" class="filter-btn ${activeFilters.year === y ? 'active' : ''}" data-year="${y}">${y}</button>`)
	];

	container.innerHTML = buttons.join('');

	container.querySelectorAll('.filter-btn').forEach(btn => {
		btn.addEventListener('click', () => {
			activeFilters.year = btn.dataset.year === 'all' ? 'all' : parseInt(btn.dataset.year);
			container.querySelectorAll('.filter-btn').forEach(b => b.classList.remove('active'));
			btn.classList.add('active');
			applyFiltersAndRender();
		});
	});
}

// Handle Pod Size filter clicks
document.querySelectorAll('[data-pod]').forEach(btn => {
	btn.addEventListener('click', () => {
		activeFilters.podSize = btn.dataset.pod === 'all' ? 'all' : parseInt(btn.dataset.pod);
		document.querySelectorAll('[data-pod]').forEach(b => b.classList.remove('active'));
		btn.classList.add('active');
		applyFiltersAndRender();
	});
});

// Combine Year + Pod Size filters and update both tables
function applyFiltersAndRender() {
	const filteredRows = allStatsRows.filter(r => {
		const matchesYear = activeFilters.year === 'all' || r.year === activeFilters.year;
		const matchesPod = activeFilters.podSize === 'all' || r.pod_size === activeFilters.podSize;
		return matchesYear && matchesPod;
	});

	renderOverallTable(filteredRows);
	renderPlayerCards(filteredRows);
	renderGamesTable(filteredRows);
}

function renderOverallTable(rows) {
	const playerStats = {};
	const seatTotals = {
		1: { games: 0, wins: 0 },
		2: { games: 0, wins: 0 },
		3: { games: 0, wins: 0 },
		4: { games: 0, wins: 0 }
	};
	let totalWins = 0;

	rows.forEach(r => {
		if (!playerStats[r.player_name]) {
			playerStats[r.player_name] = {
				games: 0,
				wins: 0,
				seats: {
					1: { games: 0, wins: 0 },
					2: { games: 0, wins: 0 },
					3: { games: 0, wins: 0 },
					4: { games: 0, wins: 0 }
				}
			};
		}

		const p = playerStats[r.player_name];
		p.games++;
		seatTotals[r.seat_order].games++;
		p.seats[r.seat_order].games++;

		if (r.is_winner) {
			p.wins++;
			totalWins++;
			seatTotals[r.seat_order].wins++;
			p.seats[r.seat_order].wins++;
		}
	});

	const totalGames = new Set(rows.map(r => r.game_id)).size;

	const tbody = document.querySelector('#overall-table tbody');
	if (totalGames === 0) {
		tbody.innerHTML = `<tr><td colspan="16">No completed games match this filter combination.</td></tr>`;
		document.querySelector('#overall-table tfoot').innerHTML = '';
		return;
	}

	tbody.innerHTML = Object.entries(playerStats)
		.sort((a, b) => b[1].wins - a[1].wins || b[1].games - a[1].games)
		.map(([name, p]) => `
			<tr>
				<td><strong>${name}</strong></td>
				<td>${p.games}</td>
				<td>${p.wins}</td>
				<td>${formatPct(p.wins, p.games)}</td>
				<td>${p.seats[1].games}</td>
				<td>${p.seats[1].wins}</td>
				<td>${formatPct(p.seats[1].wins, p.seats[1].games)}</td>
				<td>${p.seats[2].games}</td>
				<td>${p.seats[2].wins}</td>
				<td>${formatPct(p.seats[2].wins, p.seats[2].games)}</td>
				<td>${p.seats[3].games}</td>
				<td>${p.seats[3].wins}</td>
				<td>${formatPct(p.seats[3].wins, p.seats[3].games)}</td>
				<td>${p.seats[4].games}</td>
				<td>${p.seats[4].wins}</td>
				<td>${formatPct(p.seats[4].wins, p.seats[4].games)}</td>
			</tr>
		`).join('');

	const tfoot = document.querySelector('#overall-table tfoot');
	tfoot.innerHTML = `
		<tr>
			<td>Total / Seat Avg</td>
			<td>${totalGames}</td>
			<td>${totalWins}</td>
			<td>-</td>
			<td>${seatTotals[1].games}</td>
			<td>${seatTotals[1].wins}</td>
			<td>${formatPct(seatTotals[1].wins, seatTotals[1].games)}</td>
			<td>${seatTotals[2].games}</td>
			<td>${seatTotals[2].wins}</td>
			<td>${formatPct(seatTotals[2].wins, seatTotals[2].games)}</td>
			<td>${seatTotals[3].games}</td>
			<td>${seatTotals[3].wins}</td>
			<td>${formatPct(seatTotals[3].wins, seatTotals[3].games)}</td>
			<td>${seatTotals[4].games}</td>
			<td>${seatTotals[4].wins}</td>
			<td>${formatPct(seatTotals[4].wins, seatTotals[4].games)}</td>
		</tr>
	`;
}

function renderGamesTable(rows) {
	const gamesMap = {};

	rows.forEach(r => {
		if (!gamesMap[r.game_id]) {
			gamesMap[r.game_id] = {
				game_number: r.game_number,
				year: r.year,
				seats: {},
				winner: '-'
			};
		}
		gamesMap[r.game_id].seats[r.seat_order] = `${r.player_name} (${r.commander})`;
		if (r.is_winner) {
			gamesMap[r.game_id].winner = `${r.player_name} (${r.commander})`;
		}
	});

	const tbody = document.querySelector('#games-table tbody');
	const gamesList = Object.values(gamesMap);

	if (gamesList.length === 0) {
		tbody.innerHTML = `<tr><td colspan="7">No completed games match this filter combination.</td></tr>`;
		return;
	}

	tbody.innerHTML = gamesList
		.sort((a, b) => b.game_number - a.game_number)
		.map(g => `
			<tr>
				<td>#${g.game_number}</td>
				<td>${g.year}</td>
				<td>${g.seats[1] || '-'}</td>
				<td>${g.seats[2] || '-'}</td>
				<td>${g.seats[3] || '-'}</td>
				<td>${g.seats[4] || '-'}</td>
				<td class="winner-cell">${g.winner}</td>
			</tr>
		`).join('');
}

function renderPlayerCards(rows) {
	const container = document.getElementById('player-cards-container');
	if (!rows || rows.length === 0) {
		container.innerHTML = `<div class="card">No player data matches this filter combination.</div>`;
		return;
	}

	const players = {};

	rows.forEach(r => {
		if (!players[r.player_name]) {
			players[r.player_name] = {
				name: r.player_name,
				games: 0,
				wins: 0,
				commanders: {},
				pods: { 3: { games: 0, wins: 0 }, 4: { games: 0, wins: 0 } },
				seats: {
					1: { games: 0, wins: 0 },
					2: { games: 0, wins: 0 },
					3: { games: 0, wins: 0 },
					4: { games: 0, wins: 0 }
				},
				years: {}
			};
		}

		const p = players[r.player_name];
		p.games++;
		if (r.is_winner) p.wins++;

		// Commander tracking (+ earliest game_number for tie-breaking)
		if (!p.commanders[r.commander]) {
			p.commanders[r.commander] = {
				name: r.commander,
				games: 0,
				wins: 0,
				earliestGame: r.game_number
			};
		}
		const cmd = p.commanders[r.commander];
		cmd.games++;
		if (r.is_winner) cmd.wins++;
		if (r.game_number < cmd.earliestGame) cmd.earliestGame = r.game_number;

		// Pod size tracking
		if (p.pods[r.pod_size]) {
			p.pods[r.pod_size].games++;
			if (r.is_winner) p.pods[r.pod_size].wins++;
		}

		// Seat tracking
		if (p.seats[r.seat_order]) {
			p.seats[r.seat_order].games++;
			if (r.is_winner) p.seats[r.seat_order].wins++;
		}

		// Year tracking
		if (!p.years[r.year]) p.years[r.year] = { games: 0, wins: 0 };
		p.years[r.year].games++;
		if (r.is_winner) p.years[r.year].wins++;
	});

	container.innerHTML = Object.values(players)
		.sort((a, b) => b.wins - a.wins || b.games - a.games)
		.map(p => {
			// 1. Top Commander: >= 8% of player's games, highest win rate, tie -> earliest game_number
			const minGamesRequired = p.games * 0.08;
			const eligibleCommanders = Object.values(p.commanders)
				.filter(c => c.games >= minGamesRequired)
				.sort((a, b) => {
					const rateA = a.wins / a.games;
					const rateB = b.wins / b.games;
					if (rateB !== rateA) return rateB - rateA;
					return a.earliestGame - b.earliestGame;
				});

			const topCmd = eligibleCommanders[0];
			const topCmdDisplay = topCmd
				? `${topCmd.name} (${formatPct(topCmd.wins, topCmd.games)})`
				: 'N/A (< 8% threshold)';

			// 2. Favourite Seat: highest win rate among seats played (tie -> earlier seat)
			const playedSeats = Object.entries(p.seats)
				.filter(([, s]) => s.games > 0)
				.sort((a, b) => {
					const rateA = a[1].wins / a[1].games;
					const rateB = b[1].wins / b[1].games;
					if (rateB !== rateA) return rateB - rateA;
					return parseInt(a[0]) - parseInt(b[0]);
				});

			const favSeat = playedSeats[0];
			const favSeatDisplay = favSeat
				? `Seat ${favSeat[0]} (${formatPct(favSeat[1].wins, favSeat[1].games)})`
				: '-';

			// Commander rows sorted by games played, then wins
			const cmdRowsHtml = Object.values(p.commanders)
				.sort((a, b) => b.games - a.games || b.wins - a.wins)
				.map(c => `
					<tr>
						<td>${c.name}</td>
						<td>${c.games}</td>
						<td>${c.wins}</td>
						<td>${formatPct(c.wins, c.games)}</td>
					</tr>
				`).join('');

			// Pod rows
			const podRowsHtml = [3, 4].map(size => `
				<tr>
					<td>${size}-Pod</td>
					<td>${p.pods[size].games}</td>
					<td>${p.pods[size].wins}</td>
					<td>${formatPct(p.pods[size].wins, p.pods[size].games)}</td>
				</tr>
			`).join('');

			// Seat rows
			const seatRowsHtml = [1, 2, 3, 4].map(seat => `
				<tr>
					<td>Seat ${seat}</td>
					<td>${p.seats[seat].games}</td>
					<td>${p.seats[seat].wins}</td>
					<td>${formatPct(p.seats[seat].wins, p.seats[seat].games)}</td>
				</tr>
			`).join('');

			// Year rows (sorted newest year first)
			const yearRowsHtml = Object.entries(p.years)
				.sort((a, b) => parseInt(b[0]) - parseInt(a[0]))
				.map(([yr, yStats]) => `
					<tr>
						<td>${yr}</td>
						<td>${yStats.games}</td>
						<td>${yStats.wins}</td>
						<td>${formatPct(yStats.wins, yStats.games)}</td>
					</tr>
				`).join('');

			return `
				<div class="player-card">
					<h3>${p.name}</h3>
					<div class="quick-stats">
						<div class="stat-box">
							<div class="stat-label">Games Played</div>
							<div class="stat-val">${p.games}</div>
						</div>
						<div class="stat-box">
							<div class="stat-label">Win Rate</div>
							<div class="stat-val">${formatPct(p.wins, p.games)} (${p.wins}W)</div>
						</div>
						<div class="stat-box">
							<div class="stat-label">Top Commander</div>
							<div class="stat-val">${topCmdDisplay}</div>
						</div>
						<div class="stat-box">
							<div class="stat-label">Favourite Seat</div>
							<div class="stat-val">${favSeatDisplay}</div>
						</div>
					</div>

					<div class="card-section-title">Commanders</div>
					<div class="table-wrap">
						<table>
							<thead><tr><th>Commander</th><th>Games</th><th>Wins</th><th>Win %</th></tr></thead>
							<tbody>${cmdRowsHtml}</tbody>
						</table>
					</div>

					<details>
						<summary>Pod, Seat & Year Breakdowns</summary>
						
						<div class="card-section-title">By Pod Size</div>
						<table>
							<thead><tr><th>Pod</th><th>Games</th><th>Wins</th><th>Win %</th></tr></thead>
							<tbody>${podRowsHtml}</tbody>
						</table>

						<div class="card-section-title">By Seat</div>
						<table>
							<thead><tr><th>Seat</th><th>Games</th><th>Wins</th><th>Win %</th></tr></thead>
							<tbody>${seatRowsHtml}</tbody>
						</table>

						<div class="card-section-title">By Year</div>
						<table>
							<thead><tr><th>Year</th><th>Games</th><th>Wins</th><th>Win %</th></tr></thead>
							<tbody>${yearRowsHtml}</tbody>
						</table>
					</details>
				</div>
			`;
		}).join('');
}

init();