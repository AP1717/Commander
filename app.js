const SUPABASE_URL = 'https://suzmedivpzwgecbhgbks.supabase.co';
const SUPABASE_KEY = 'sb_publishable_EU98MMH1xKJ2CVgFaH8iag_qJPYPDXr';
const db = supabase.createClient(SUPABASE_URL, SUPABASE_KEY);

let allPlayers = [];
let allDecks = []; // Includes both active and retired decks so we can toggle status
let allStatsRows = [];

let activeFilters = {
	year: 'all',
	podSize: 'all'
};
let selectedPlayerId = null;

// Sort & Expand states
let overallSort = { key: 'wins', dir: 'desc' };
let cmdSort = { key: 'wins', dir: 'desc' };
let showOverallSeats = false;
let showCmdSeats = false;

async function init() {
	await fetchRoster();
	buildSeatInputs();
	refreshDashboard();
}

async function fetchRoster() {
	const { data: players } = await db.from('players').select('*').order('name');
	const { data: decks } = await db.from('decks').select('*').order('commander');
	allPlayers = players || [];
	allDecks = decks || [];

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

	const { error } = await db.from('decks').insert([{ player_id: playerId, commander, is_active: true }]);
	if (error) return alert('Error adding commander: ' + error.message);

	commanderInput.value = '';
	await fetchRoster();
	buildSeatInputs();
	applyFiltersAndRender();
	alert(`Added commander: ${commander}`);
});

// Toggle Active / Retired status for a commander
async function toggleDeckActive(deckId, newState) {
	const { error } = await db.from('decks').update({ is_active: newState }).eq('id', deckId);
	if (error) return alert('Error updating deck status: ' + error.message);

	await fetchRoster();
	buildSeatInputs();
	applyFiltersAndRender();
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

			// Only show active decks in the Start Game dropdown
			const playerDecks = allDecks.filter(d => d.player_id === playerId && d.is_active);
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

// Sorting helper for 16-column tables
function sortStatsArray(arr, sortState) {
	return arr.sort((a, b) => {
		let valA, valB;
		const k = sortState.key;

		if (k === 'name') {
			valA = a.name.toLowerCase();
			valB = b.name.toLowerCase();
			return sortState.dir === 'asc' ? valA.localeCompare(valB) : valB.localeCompare(valA);
		} else if (k === 'games') {
			valA = a.games; valB = b.games;
		} else if (k === 'wins') {
			valA = a.wins; valB = b.wins;
		} else if (k === 'winRate') {
			valA = a.games > 0 ? a.wins / a.games : -1;
			valB = b.games > 0 ? b.wins / b.games : -1;
		} else if (k.startsWith('s')) {
			const seatNum = parseInt(k[1]);
			const metric = k.slice(3);
			const sA = a.seats[seatNum];
			const sB = b.seats[seatNum];
			if (metric === 'games') { valA = sA.games; valB = sB.games; }
			else if (metric === 'wins') { valA = sA.wins; valB = sB.wins; }
			else if (metric === 'winRate') {
				valA = sA.games > 0 ? sA.wins / sA.games : -1;
				valB = sB.games > 0 ? sB.wins / sB.games : -1;
			}
		}

		if (valA === valB) return b.games - a.games;
		return sortState.dir === 'asc' ? valA - valB : valB - valA;
	});
}

// Fetch data from Supabase
async function loadTables() {
	const { data: rows } = await db.from('game_stats_view').select('*').range(0, 9999);
	allStatsRows = rows || [];

	buildYearDropdown();
	applyFiltersAndRender();
}

// Year Dropdown
function buildYearDropdown() {
	const select = document.getElementById('year-select');
	const years = [...new Set(allStatsRows.map(r => r.year))].sort((a, b) => b - a);

	if (activeFilters.year !== 'all' && !years.includes(activeFilters.year)) {
		activeFilters.year = 'all';
	}

	select.innerHTML = `<option value="all">All Time</option>` +
		years.map(y => `<option value="${y}" ${activeFilters.year === y ? 'selected' : ''}>${y}</option>`).join('');
}

document.getElementById('year-select').addEventListener('change', (e) => {
	activeFilters.year = e.target.value === 'all' ? 'all' : parseInt(e.target.value);
	applyFiltersAndRender();
});

// Pod Size Filter Buttons
document.querySelectorAll('[data-pod]').forEach(btn => {
	btn.addEventListener('click', () => {
		activeFilters.podSize = btn.dataset.pod === 'all' ? 'all' : parseInt(btn.dataset.pod);
		document.querySelectorAll('[data-pod]').forEach(b => b.classList.remove('active'));
		btn.classList.add('active');
		applyFiltersAndRender();
	});
});

// Toggle Seat Columns on Overall Table
document.getElementById('toggle-overall-seats').addEventListener('click', (e) => {
	showOverallSeats = !showOverallSeats;
	document.getElementById('overall-table-wrap').classList.toggle('hide-seats', !showOverallSeats);
	e.target.textContent = showOverallSeats ? '− Hide Seat 1–4 Breakdown' : '+ Show Seat 1–4 Breakdown';
});

// Wire up sorting on Overall Table headers
document.querySelectorAll('#overall-table th.sortable').forEach(th => {
	th.addEventListener('click', () => {
		const key = th.dataset.sort;
		if (overallSort.key === key) {
			overallSort.dir = overallSort.dir === 'desc' ? 'asc' : 'desc';
		} else {
			overallSort = { key, dir: key === 'name' ? 'asc' : 'desc' };
		}
		applyFiltersAndRender();
	});
});

function applyFiltersAndRender() {
	const filteredRows = allStatsRows.filter(r => {
		const matchesYear = activeFilters.year === 'all' || r.year === activeFilters.year;
		const matchesPod = activeFilters.podSize === 'all' || r.pod_size === activeFilters.podSize;
		return matchesYear && matchesPod;
	});

	renderOverallTable(filteredRows);
	renderPlayerDeepDive(filteredRows);
	renderGamesTable(filteredRows);
}

function renderOverallTable(rows) {
	// Update sort indicators in header
	document.querySelectorAll('#overall-table th.sortable').forEach(th => {
		const baseText = th.textContent.replace(/ [▲▼]$/, '');
		th.textContent = th.dataset.sort === overallSort.key
			? `${baseText} ${overallSort.dir === 'asc' ? '▲' : '▼'}`
			: baseText;
	});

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
				name: r.player_name,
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

	const sortedPlayers = sortStatsArray(Object.values(playerStats), overallSort);

	tbody.innerHTML = sortedPlayers.map(p => `
		<tr>
			<td><strong>${p.name}</strong></td>
			<td class="overall-col">${p.games}</td>
			<td class="overall-col">${p.wins}</td>
			<td class="overall-col overall-end">${formatPct(p.wins, p.games)}</td>
			<td class="seat-col">${p.seats[1].games}</td>
			<td class="seat-col">${p.seats[1].wins}</td>
			<td class="seat-col">${formatPct(p.seats[1].wins, p.seats[1].games)}</td>
			<td class="seat-col">${p.seats[2].games}</td>
			<td class="seat-col">${p.seats[2].wins}</td>
			<td class="seat-col">${formatPct(p.seats[2].wins, p.seats[2].games)}</td>
			<td class="seat-col">${p.seats[3].games}</td>
			<td class="seat-col">${p.seats[3].wins}</td>
			<td class="seat-col">${formatPct(p.seats[3].wins, p.seats[3].games)}</td>
			<td class="seat-col">${p.seats[4].games}</td>
			<td class="seat-col">${p.seats[4].wins}</td>
			<td class="seat-col">${formatPct(p.seats[4].wins, p.seats[4].games)}</td>
		</tr>
	`).join('');

	const tfoot = document.querySelector('#overall-table tfoot');
	tfoot.innerHTML = `
		<tr>
			<td>Total / Seat Avg</td>
			<td class="overall-col">${totalGames}</td>
			<td class="overall-col">${totalWins}</td>
			<td class="overall-col overall-end">-</td>
			<td class="seat-col">${seatTotals[1].games}</td>
			<td class="seat-col">${seatTotals[1].wins}</td>
			<td class="seat-col">${formatPct(seatTotals[1].wins, seatTotals[1].games)}</td>
			<td class="seat-col">${seatTotals[2].games}</td>
			<td class="seat-col">${seatTotals[2].wins}</td>
			<td class="seat-col">${formatPct(seatTotals[2].wins, seatTotals[2].games)}</td>
			<td class="seat-col">${seatTotals[3].games}</td>
			<td class="seat-col">${seatTotals[3].wins}</td>
			<td class="seat-col">${formatPct(seatTotals[3].wins, seatTotals[3].games)}</td>
			<td class="seat-col">${seatTotals[4].games}</td>
			<td class="seat-col">${seatTotals[4].wins}</td>
			<td class="seat-col">${formatPct(seatTotals[4].wins, seatTotals[4].games)}</td>
		</tr>
	`;
}

// Player Dropdown & Deep Dive
function renderPlayerDeepDive(rows) {
	const select = document.getElementById('player-deep-select');
	const detailContainer = document.getElementById('player-deep-dive-container');

	if (!rows || rows.length === 0) {
		select.innerHTML = `<option value="">No players</option>`;
		detailContainer.innerHTML = `<p>No player data matches this filter combination.</p>`;
		return;
	}

	const playerMap = {};
	rows.forEach(r => {
		if (!playerMap[r.player_id]) {
			playerMap[r.player_id] = { id: r.player_id, name: r.player_name };
		}
	});

	const availablePlayers = Object.values(playerMap).sort((a, b) => a.name.localeCompare(b.name));

	if (!selectedPlayerId || !playerMap[selectedPlayerId]) {
		selectedPlayerId = availablePlayers[0].id;
	}

	select.innerHTML = availablePlayers.map(p => `
		<option value="${p.id}" ${p.id === selectedPlayerId ? 'selected' : ''}>${p.name}</option>
	`).join('');

	select.onchange = (e) => {
		selectedPlayerId = e.target.value;
		renderPlayerDeepDive(rows);
	};

	const pRows = rows.filter(r => r.player_id === selectedPlayerId);
	const playerName = playerMap[selectedPlayerId].name;

	let totalGames = 0;
	let totalWins = 0;
	const commanders = {};
	const pods = { 3: { games: 0, wins: 0 }, 4: { games: 0, wins: 0 } };
	const seats = {
		1: { games: 0, wins: 0 },
		2: { games: 0, wins: 0 },
		3: { games: 0, wins: 0 },
		4: { games: 0, wins: 0 }
	};
	const years = {};

	// Seed commanders from allDecks so even 0-game active decks show up for "Longest Unplayed"
	allDecks.filter(d => d.player_id === selectedPlayerId).forEach(d => {
		commanders[d.id] = {
			deckId: d.id,
			name: d.commander,
			isActive: d.is_active,
			games: 0,
			wins: 0,
			earliestGame: Infinity,
			latestGame: 0,
			seats: {
				1: { games: 0, wins: 0 },
				2: { games: 0, wins: 0 },
				3: { games: 0, wins: 0 },
				4: { games: 0, wins: 0 }
			}
		};
	});

	pRows.forEach(r => {
		totalGames++;
		if (r.is_winner) totalWins++;

		if (!commanders[r.deck_id]) {
			commanders[r.deck_id] = {
				deckId: r.deck_id,
				name: r.commander,
				isActive: true,
				games: 0,
				wins: 0,
				earliestGame: Infinity,
				latestGame: 0,
				seats: {
					1: { games: 0, wins: 0 },
					2: { games: 0, wins: 0 },
					3: { games: 0, wins: 0 },
					4: { games: 0, wins: 0 }
				}
			};
		}

		const cmd = commanders[r.deck_id];
		cmd.games++;
		cmd.seats[r.seat_order].games++;
		if (r.is_winner) {
			cmd.wins++;
			cmd.seats[r.seat_order].wins++;
		}
		if (r.game_number < cmd.earliestGame) cmd.earliestGame = r.game_number;
		if (r.game_number > cmd.latestGame) cmd.latestGame = r.game_number;

		if (pods[r.pod_size]) {
			pods[r.pod_size].games++;
			if (r.is_winner) pods[r.pod_size].wins++;
		}
		if (seats[r.seat_order]) {
			seats[r.seat_order].games++;
			if (r.is_winner) seats[r.seat_order].wins++;
		}
		if (!years[r.year]) years[r.year] = { games: 0, wins: 0 };
		years[r.year].games++;
		if (r.is_winner) years[r.year].wins++;
	});

	// 1. Top Commander (>= 8% of player's games, highest win rate, tie -> earliest game_number)
	const minGamesRequired = totalGames * 0.08;
	const eligibleCommanders = Object.values(commanders)
		.filter(c => c.games > 0 && c.games >= minGamesRequired)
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

	// 2. Favourite Seat
	const playedSeats = Object.entries(seats)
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

	// 3. Longest Unplayed Active Deck (checks ALL-TIME latest game for active decks)
	const allTimePlayerRows = allStatsRows.filter(r => r.player_id === selectedPlayerId);
	const allTimeLatestByDeck = {};
	allTimePlayerRows.forEach(r => {
		if (!allTimeLatestByDeck[r.deck_id] || r.game_number > allTimeLatestByDeck[r.deck_id]) {
			allTimeLatestByDeck[r.deck_id] = r.game_number;
		}
	});
	const globalMaxGame = allStatsRows.reduce((max, r) => Math.max(max, r.game_number), 0);

	const activePlayerDecks = allDecks
		.filter(d => d.player_id === selectedPlayerId && d.is_active)
		.map(d => ({
			name: d.commander,
			lastGame: allTimeLatestByDeck[d.id] || 0
		}))
		.sort((a, b) => a.lastGame - b.lastGame);

	let dustyDeckHtml = '<div class="stat-val">-</div>';
	if (activePlayerDecks.length > 0) {
		const dusty = activePlayerDecks[0];
		const subText = dusty.lastGame === 0
			? 'Never played yet!'
			: `Last played: Game #${dusty.lastGame} (${globalMaxGame - dusty.lastGame} games ago)`;
		dustyDeckHtml = `
			<div class="stat-val">${dusty.name}</div>
			<div class="stat-sub">${subText}</div>
		`;
	}

	// Filter out 0-game retired decks unless they have games in the current filter
	const visibleCommanders = Object.values(commanders).filter(c => c.games > 0 || c.isActive);
	const sortedCommanders = sortStatsArray(visibleCommanders, cmdSort);

	const sortIcon = (key) => cmdSort.key === key ? (cmdSort.dir === 'asc' ? ' ▲' : ' ▼') : '';

	const cmdDeepRowsHtml = sortedCommanders.map(c => `
		<tr class="${c.isActive ? '' : 'retired-row'}">
			<td><strong>${c.name}</strong> ${c.isActive ? '' : '<small>(Retired)</small>'}</td>
			<td class="overall-col">${c.games}</td>
			<td class="overall-col">${c.wins}</td>
			<td class="overall-col overall-end">${formatPct(c.wins, c.games)}</td>
			<td class="seat-col">${c.seats[1].games}</td>
			<td class="seat-col">${c.seats[1].wins}</td>
			<td class="seat-col">${formatPct(c.seats[1].wins, c.seats[1].games)}</td>
			<td class="seat-col">${c.seats[2].games}</td>
			<td class="seat-col">${c.seats[2].wins}</td>
			<td class="seat-col">${formatPct(c.seats[2].wins, c.seats[2].games)}</td>
			<td class="seat-col">${c.seats[3].games}</td>
			<td class="seat-col">${c.seats[3].wins}</td>
			<td class="seat-col">${formatPct(c.seats[3].wins, c.seats[3].games)}</td>
			<td class="seat-col">${c.seats[4].games}</td>
			<td class="seat-col">${c.seats[4].wins}</td>
			<td class="seat-col">${formatPct(c.seats[4].wins, c.seats[4].games)}</td>
			<td>
				<button type="button" class="sm-btn" onclick="toggleDeckActive('${c.deckId}', ${!c.isActive})">
					${c.isActive ? 'Retire' : 'Reactivate'}
				</button>
			</td>
		</tr>
	`).join('');

	const podRowsHtml = [3, 4].map(size => `
		<tr>
			<td>${size}-Pod</td>
			<td>${pods[size].games}</td>
			<td>${pods[size].wins}</td>
			<td>${formatPct(pods[size].wins, pods[size].games)}</td>
		</tr>
	`).join('');

	const seatRowsHtml = [1, 2, 3, 4].map(seat => `
		<tr>
			<td>Seat ${seat}</td>
			<td>${seats[seat].games}</td>
			<td>${seats[seat].wins}</td>
			<td>${formatPct(seats[seat].wins, seats[seat].games)}</td>
		</tr>
	`).join('');

	const yearRowsHtml = Object.entries(years)
		.sort((a, b) => parseInt(b[0]) - parseInt(a[0]))
		.map(([yr, yStats]) => `
			<tr>
				<td>${yr}</td>
				<td>${yStats.games}</td>
				<td>${yStats.wins}</td>
				<td>${formatPct(yStats.wins, yStats.games)}</td>
			</tr>
		`).join('');

	detailContainer.innerHTML = `
		<div class="quick-stats">
			<div class="stat-box">
				<div class="stat-label">Games Played</div>
				<div class="stat-val">${totalGames}</div>
			</div>
			<div class="stat-box">
				<div class="stat-label">Win Rate</div>
				<div class="stat-val">${formatPct(totalWins, totalGames)} (${totalWins}W)</div>
			</div>
			<div class="stat-box">
				<div class="stat-label">Top Commander</div>
				<div class="stat-val">${topCmdDisplay}</div>
			</div>
			<div class="stat-box">
				<div class="stat-label">Favourite Seat</div>
				<div class="stat-val">${favSeatDisplay}</div>
			</div>
			<div class="stat-box">
				<div class="stat-label">Longest Unplayed Active Deck</div>
				${dustyDeckHtml}
			</div>
		</div>

		<div class="theme-cmd">
			<div class="table-header-row">
				<div class="card-section-title" style="margin: 0;">${playerName}'s Commanders</div>
				<button type="button" id="toggle-cmd-seats" class="sm-btn">
					${showCmdSeats ? '− Hide Seat 1–4 Breakdown' : '+ Show Seat 1–4 Breakdown'}
				</button>
			</div>
			<div class="table-wrap ${showCmdSeats ? '' : 'hide-seats'}" id="cmd-table-wrap">
				<table id="cmd-deep-table">
					<thead>
						<tr>
							<th rowspan="2" class="sortable" data-cmd-sort="name">Commander${sortIcon('name')}</th>
							<th colspan="3" class="overall-col overall-end">Overall</th>
							<th colspan="3" class="seat-col">Seat 1</th>
							<th colspan="3" class="seat-col">Seat 2</th>
							<th colspan="3" class="seat-col">Seat 3</th>
							<th colspan="3" class="seat-col">Seat 4</th>
							<th rowspan="2">Status</th>
						</tr>
						<tr>
							<th class="sortable overall-col" data-cmd-sort="games">Games${sortIcon('games')}</th>
							<th class="sortable overall-col" data-cmd-sort="wins">Wins${sortIcon('wins')}</th>
							<th class="sortable overall-col overall-end" data-cmd-sort="winRate">Win %${sortIcon('winRate')}</th>
							<th class="sortable seat-col" data-cmd-sort="s1_games">Games${sortIcon('s1_games')}</th>
							<th class="sortable seat-col" data-cmd-sort="s1_wins">Wins${sortIcon('s1_wins')}</th>
							<th class="sortable seat-col" data-cmd-sort="s1_winRate">Win %${sortIcon('s1_winRate')}</th>
							<th class="sortable seat-col" data-cmd-sort="s2_games">Games${sortIcon('s2_games')}</th>
							<th class="sortable seat-col" data-cmd-sort="s2_wins">Wins${sortIcon('s2_wins')}</th>
							<th class="sortable seat-col" data-cmd-sort="s2_winRate">Win %${sortIcon('s2_winRate')}</th>
							<th class="sortable seat-col" data-cmd-sort="s3_games">Games${sortIcon('s3_games')}</th>
							<th class="sortable seat-col" data-cmd-sort="s3_wins">Wins${sortIcon('s3_wins')}</th>
							<th class="sortable seat-col" data-cmd-sort="s3_winRate">Win %${sortIcon('s3_winRate')}</th>
							<th class="sortable seat-col" data-cmd-sort="s4_games">Games${sortIcon('s4_games')}</th>
							<th class="sortable seat-col" data-cmd-sort="s4_wins">Wins${sortIcon('s4_wins')}</th>
							<th class="sortable seat-col" data-cmd-sort="s4_winRate">Win %${sortIcon('s4_winRate')}</th>
						</tr>
					</thead>
					<tbody>${cmdDeepRowsHtml}</tbody>
					<tfoot>
						<tr>
							<td>${playerName} Total</td>
							<td class="overall-col">${totalGames}</td>
							<td class="overall-col">${totalWins}</td>
							<td class="overall-col overall-end">${formatPct(totalWins, totalGames)}</td>
							<td class="seat-col">${seats[1].games}</td>
							<td class="seat-col">${seats[1].wins}</td>
							<td class="seat-col">${formatPct(seats[1].wins, seats[1].games)}</td>
							<td class="seat-col">${seats[2].games}</td>
							<td class="seat-col">${seats[2].wins}</td>
							<td class="seat-col">${formatPct(seats[2].wins, seats[2].games)}</td>
							<td class="seat-col">${seats[3].games}</td>
							<td class="seat-col">${seats[3].wins}</td>
							<td class="seat-col">${formatPct(seats[3].wins, seats[3].games)}</td>
							<td class="seat-col">${seats[4].games}</td>
							<td class="seat-col">${seats[4].wins}</td>
							<td class="seat-col">${formatPct(seats[4].wins, seats[4].games)}</td>
							<td>-</td>
						</tr>
					</tfoot>
				</table>
			</div>
		</div>

		<div class="sub-grid">
			<div class="theme-pod">
				<div class="card-section-title">By Pod Size</div>
				<table>
					<thead><tr><th>Pod</th><th>Games</th><th>Wins</th><th>Win %</th></tr></thead>
					<tbody>${podRowsHtml}</tbody>
				</table>
			</div>
			<div class="theme-seat">
				<div class="card-section-title">By Seat</div>
				<table>
					<thead><tr><th>Seat</th><th>Games</th><th>Wins</th><th>Win %</th></tr></thead>
					<tbody>${seatRowsHtml}</tbody>
				</table>
			</div>
			<div class="theme-year">
				<div class="card-section-title">By Year</div>
				<table>
					<thead><tr><th>Year</th><th>Games</th><th>Wins</th><th>Win %</th></tr></thead>
					<tbody>${yearRowsHtml}</tbody>
				</table>
			</div>
		</div>
	`;

	// Wire up expand button & column sorting inside the dynamically rendered Commander table
	document.getElementById('toggle-cmd-seats').addEventListener('click', () => {
		showCmdSeats = !showCmdSeats;
		renderPlayerDeepDive(rows);
	});

	document.querySelectorAll('#cmd-deep-table th.sortable').forEach(th => {
		th.addEventListener('click', () => {
			const key = th.dataset.cmdSort;
			if (cmdSort.key === key) {
				cmdSort.dir = cmdSort.dir === 'desc' ? 'asc' : 'desc';
			} else {
				cmdSort = { key, dir: key === 'name' ? 'asc' : 'desc' };
			}
			renderPlayerDeepDive(rows);
		});
	});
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

init();