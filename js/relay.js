// THE RELAY SERVER (asked for by the owner: friends on different internet connections must be able to join).
// Some networks (school, some mobile internet) do not let two computers talk directly. Then the game goes through this
// server in the middle. It is only used when the direct way does not work. Empty = no relay, the game works as before.
//
// Yahan apne relay account ki teeno cheezein '' ke beech paste karein, phir file save karein.
// Example:   server: 'relay1.example.com:3478',
// These are the RELAY's own username and password, never the password you log in to the website with:
// everybody who opens the game can read this file.
export const RELAY = {
  server: 'free.expressturn.com:3478',
  username: '000000002113666870',
  password: 'OkZkep+7smzLeYQvSIivsr1HHzk=',
};

// the list the browser needs: both ways to reach the relay (udp is faster, tcp gets through more networks)
export function relayServers() {
  const server = RELAY.server.trim(), username = RELAY.username.trim(), credential = RELAY.password.trim();
  if (!server || !username || !credential) return [];
  const m = /^(turns?):/i.exec(server), kind = m ? m[1].toLowerCase() : 'turn';
  const address = server.replace(/^turns?:(\/\/)?/i, '').replace(/[?/].*$/, '');
  return [{ urls: (kind === 'turns' ? ['tcp'] : ['udp', 'tcp']).map(way => `${kind}:${address}?transport=${way}`), username, credential }];
}
