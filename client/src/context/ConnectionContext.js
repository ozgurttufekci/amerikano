import React, { createContext, useState, useContext, useEffect } from 'react';
import { websocketService } from '../services/websocket';

const ConnectionContext = createContext();

export function ConnectionProvider({ children }) {
    const [isConnected, setIsConnected] = useState(websocketService.getConnectionStatus());

    useEffect(() => {
        const handleConnectionChange = (connected) => {
            setIsConnected(connected);
        };

        websocketService.addConnectionListener(handleConnectionChange);
        
        return () => {
            websocketService.removeConnectionListener(handleConnectionChange);
        };
    }, []);

    return (
        <ConnectionContext.Provider value={isConnected}>
            {children}
        </ConnectionContext.Provider>
    );
}

export function useConnection() {
    return useContext(ConnectionContext);
} 