import React from "react";
import { BrowserRouter as Router, Routes, Route } from "react-router-dom";
import MainMenu from "./MainMenu";
import LobbyPage from "./LobbyPage";
import GamePage from "./GamePage";

function App() {
    return (
        <Router>
            <Routes>
                <Route path="/" element={<MainMenu />} />
                <Route path="/lobby/:sessionId/:playerName" element={<LobbyPage />} />
                <Route path="/game/:sessionId" element={<GamePage />} />
            </Routes>
        </Router>
    );
}

export default App;
